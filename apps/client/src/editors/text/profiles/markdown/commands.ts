import {
  EditorSelection,
  EditorState,
  Prec,
  type ChangeSpec,
  type Extension,
  type Line,
  type SelectionRange,
  type StateCommand,
  type Text,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView, keymap, type KeyBinding } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { startCompletion } from "@codemirror/autocomplete";
import { indentUnit, syntaxTree } from "@codemirror/language";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import { taskChecked } from "../../../../rules/mirrored";
import { dispatchTaskToggles, type TaskSymbolEdit } from "./task-toggle";
import { nextMarker, listItem, type ListEntry } from "../../../../rules/syntax";
import { isStrictlyInsideCode } from "./parser";
import { duplicating, textKeymap } from "../../commands";
import { hideable, isOneComment } from "./comments/hide";
import { elementMarksAt } from "./cursor-elements";
import { besideAddress, copyWithoutIds, isAddressLine } from "./block-id";
import { belowTitle } from "./blocks/header-guard";
import { perBlock } from "./per-block";
import { keyboardPlatform, matchesPlacedDigit } from "../../../../ui/commands";
import { fileText, withLineBreaks } from "../../line-breaks";
import { smartLists } from "../../smart-lists";
import { addProperty, moveProperty } from "./properties";
import { declaredLanguage, frontmatterRange } from "./render";
import { cellOrder } from "./table-model";
import { resolvedLanguage } from "../../../../i18n/strings";
import { moveToColumn } from "./callout";
import { toggleFormat } from "./format-toggle";
import { EDIT_FORMULA_CHORD, editFormulaCommand } from "./math-open";
import { renumberChanges, renumberLists } from "./renumber";

// ── Formattazione inline ─────────────────────────────────────────────────────

/// Corsa di `*` contigui a ridosso di `pos`, verso sinistra o destra. Serve a
/// non scambiare il `**` del grassetto per un `*` di corsivo: `*x*`, `**x**` e
/// `***x***` si distinguono per la *parità* della corsa, non guardando un solo
/// carattere. Lo stesso per `~`: il pedice è una tilde sola, `~~` è barrato.
function starRun(state: EditorState, pos: number, dir: -1 | 1, mark = "*"): number {
  let n = 0;
  for (;;) {
    const p = dir === -1 ? pos - n - 1 : pos + n;
    if (p < 0 || p >= state.doc.length) return n;
    if (state.doc.sliceString(p, p + 1) !== mark) return n;
    n += 1;
  }
}

/// I marcatori stanno subito *fuori* da `[from,to)`? Per il corsivo il singolo
/// `*` conta solo se le corse ai due lati sono dispari: dentro `**…**` non c'è
/// un corsivo da togliere, c'è un grassetto da lasciare in pace.
function wrappedOutside(
  state: EditorState,
  from: number,
  to: number,
  open: string,
  close: string,
): boolean {
  if (from < open.length) return false;
  if (state.doc.sliceString(from - open.length, from) !== open) return false;
  if (state.doc.sliceString(to, to + close.length) !== close) return false;
  if (open === "~") return starRun(state, from, -1, "~") === 1 && starRun(state, to, 1, "~") === 1;
  if (open !== "*") return true;
  return starRun(state, from, -1) % 2 === 1 && starRun(state, to, 1) % 2 === 1;
}

/// I marcatori stanno *dentro* la selezione (`‹**x**›`)? Stessa regola di
/// parità del caso "fuori" per il corsivo.
function wrappedInside(sel: string, open: string, close: string): boolean {
  if (sel.length < open.length + close.length) return false;
  if (!sel.startsWith(open) || !sel.endsWith(close)) return false;
  if (open === "~") return !sel.startsWith("~~") && !sel.endsWith("~~");
  if (open !== "*") return true;
  let l = 0;
  while (l < sel.length && sel.charAt(l) === "*") l += 1;
  let r = 0;
  while (r < sel.length - l && sel.charAt(sel.length - 1 - r) === "*") r += 1;
  return l % 2 === 1 && r % 2 === 1;
}

type RangeEdit = ReturnType<Parameters<EditorState["changeByRange"]>[0]>;

/// Il commento dove due segni in più ne romperebbero un altro: dentro un
/// commento il cursore lo toglie, e una scelta torna a vista da sola; una scelta
/// che ne contiene, o ne attraversa il bordo, diventa un commento unico.
function commentEdit(state: EditorState, range: SelectionRange): RangeEdit | null {
  const text = state.doc.sliceString(range.from, range.to);
  let from = range.from + text.length - text.trimStart().length;
  let to = range.to - (text.length - text.trimEnd().length);
  if (!range.empty && from >= to) return null;
  const around = elementMarksAt(state, { from, to, empty: from === to }, "comment");
  if (around && around.openTo <= from && to <= around.closeFrom) {
    if (around.openTo === around.closeFrom) return null;
    const { openTo, closeFrom } = around;
    const before = range.empty ? "" : state.doc.sliceString(openTo, from);
    const after = range.empty ? "" : state.doc.sliceString(to, closeFrom);
    const shut = before && `${hideable(before)}%%`;
    return {
      changes: [
        before ? { from: openTo, to: from, insert: shut } : { from: around.from, to: openTo },
        after ? { from: to, insert: "%%" } : { from: closeFrom, to: around.to },
      ],
      range: range.empty
        ? EditorSelection.cursor(range.head - 2)
        : EditorSelection.range(before ? openTo + shut.length : from - 2, (before ? openTo + shut.length : from - 2) + to - from),
    };
  }
  if (range.empty) return null;
  from = elementMarksAt(state, { from, to: from, empty: true }, "comment")?.from ?? from;
  to = elementMarksAt(state, { from: to, to, empty: true }, "comment")?.to ?? to;
  const chosen = state.doc.sliceString(from, to);
  const hidden = hideable(chosen);
  if (isOneComment(chosen) || hidden === chosen) return null;
  return {
    changes: { from, to, insert: `%%${hidden}%%` },
    range: EditorSelection.range(from + 2, from + 2 + hidden.length),
  };
}

/// Toggle di un marcatore inline sulla selezione — o sulla parola sotto il
/// cursore, o (senza parola) su una coppia vuota col cursore in mezzo. "Già
/// formattato" vale sia coi marcatori inclusi nella selezione sia con la
/// parola dentro i marcatori: nei due casi si tolgono, altrimenti si avvolge.
/// I formati della barra passano da `toggleFormat` (`format-toggle.ts`).
/// `own` fa da sé ciò che la regola comune sbaglierebbe, o lascia fare a lei
/// (`null`).
function toggleWrap(open: string, close: string = open, own?: (state: EditorState, range: SelectionRange) => RangeEdit | null): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    dispatch(
      state.update(
        state.changeByRange((range) => {
          const done = own?.(state, range);
          if (done) return done;
          const backward = range.anchor > range.head;
          const orient = (from: number, to: number) =>
            backward ? EditorSelection.range(to, from) : EditorSelection.range(from, to);
          let { from, to } = range;
          let hadWord = from !== to;
          if (from !== to) {
            // Gli spazi ai bordi della selezione restano fuori dai marcatori:
            // `**parola **` non è grassetto, e `* parola*` a inizio riga è una
            // voce di lista. Una selezione di soli spazi non ha niente da
            // formattare e riceve la coppia vuota alla fine.
            // Il testo con "\n": le sue lunghezze sono posizioni del documento.
            const text = state.doc.sliceString(from, to);
            const lead = text.length - text.trimStart().length;
            const trail = text.length - text.trimEnd().length;
            if (lead === text.length) {
              from = to;
              hadWord = false;
            } else {
              from += lead;
              to -= trail;
            }
          }
          if (from === to && range.empty) {
            if (
              from >= open.length &&
              state.doc.sliceString(from - open.length, from) === open &&
              state.doc.sliceString(from, from + close.length) === close
            ) {
              return {
                changes: [
                  { from: from - open.length, to: from },
                  { from, to: from + close.length },
                ],
                range: EditorSelection.cursor(from - open.length),
              };
            }
            const word = state.wordAt(range.head);
            if (word) {
              ({ from, to } = word);
              hadWord = true;
            }
          }
          if (open === "[[" && close === "]]") {
            const line = state.doc.lineAt(from);
            const lineText = line.text;
            const localFrom = from - line.from;
            const localTo = to - line.from;
            const wikilinks = /\[\[[^\]\n]*\|[^\]\n]*\]\]/g;
            let match: RegExpExecArray | null;
            while ((match = wikilinks.exec(lineText))) {
              const start = match.index;
              const end = start + match[0].length;
              const pipe = match[0].indexOf("|");
              if (localFrom >= start + pipe + 1 && localTo <= end - 2) {
                from = line.from + start;
                to = line.from + end;
                break;
              }
            }
          }
          if (from === to && !hadWord) {
            return {
              changes: { from, insert: open + close },
              range: EditorSelection.cursor(from + open.length),
            };
          }
          if (wrappedInside(state.doc.sliceString(from, to), open, close)) {
            return {
              changes: [
                { from, to: from + open.length },
                { from: to - close.length, to },
              ],
              range: orient(from, to - open.length - close.length),
            };
          }
          if (wrappedOutside(state, from, to, open, close)) {
            return {
              changes: [
                { from: from - open.length, to: from },
                { from: to, to: to + close.length },
              ],
              range: orient(from - open.length, to - open.length),
            };
          }
          return {
            changes: [
              { from, insert: open },
              { from: to, insert: close },
            ],
            range: orient(from + open.length, to + open.length),
          };
        }),
        { scrollIntoView: true, userEvent: "input" },
      ),
    );
    return true;
  };
}

export const toggleBold = toggleFormat("strong");
export const toggleItalic = toggleFormat("em");
export const toggleStrikethrough = toggleFormat("strike");
/// Sottolineato, apice e pedice: `<u>` della Lettura, `^x^` e `~x~` (0228).
export const toggleUnderline = toggleFormat("underline");
export const toggleSuperscript = toggleFormat("sup");
export const toggleSubscript = toggleFormat("sub");
/// I delimitatori devono essere più lunghi di ogni corsa di backtick nel
/// contenuto. Il padding CommonMark separa i backtick ai bordi e preserva gli
/// spazi significativi; il parser individua il tratto da liberare al toggle.
export const toggleInlineCode = perBlock(({ state, dispatch }) => {
  if (state.readOnly) return false;
  dispatch(
    state.update(
      state.changeByRange((range) => {
        const orient = (from: number, to: number) =>
          range.anchor > range.head ? EditorSelection.range(to, from) : EditorSelection.range(from, to);
        let node = syntaxTree(state).resolveInner(range.from, 1);
        while (node.name !== "InlineCode" && node.parent) node = node.parent;
        if (node.name === "InlineCode" && range.to <= node.to) {
          const marks = node.getChildren("CodeMark");
          if (marks.length === 2) {
            let contentFrom = marks[0].to;
            let contentTo = marks[1].from;
            const content = state.doc.sliceString(contentFrom, contentTo);
            if (content.startsWith(" ") && content.endsWith(" ") && /\S/.test(content)) {
              contentFrom++;
              contentTo--;
            }
            return {
              changes: [{ from: node.from, to: contentFrom }, { from: contentTo, to: node.to }],
              range: orient(node.from, node.from + contentTo - contentFrom),
            };
          }
        }
        let { from, to } = range;
        if (range.empty) {
          if (from > 0 && state.doc.sliceString(from - 1, from + 1) === "``") {
            return {
              changes: { from: from - 1, to: from + 1 },
              range: EditorSelection.cursor(from - 1),
            };
          }
          const word = state.wordAt(from);
          if (word) ({ from, to } = word);
        }
        const content = state.doc.sliceString(from, to);
        let width = 1;
        for (const match of content.matchAll(/`+/g)) width = Math.max(width, match[0].length + 1);
        const fence = "`".repeat(width);
        const padded = content.startsWith("`") || content.endsWith("`") ||
          (content.startsWith(" ") && content.endsWith(" ") && /\S/.test(content));
        const open = fence + (padded ? " " : "");
        const close = (padded ? " " : "") + fence;
        return {
          changes: [{ from, insert: open }, { from: to, insert: close }],
          range: orient(from + open.length, to + open.length),
        };
      }),
      { scrollIntoView: true, userEvent: "input" },
    ),
  );
  return true;
});
export const toggleWikilink = perBlock(toggleWrap("[[", "]]"), false);
/// Dopo il wikilink di Ctrl K (UX-1805): col cursore in un `[[]]` vuoto si
/// apre subito la scelta della nota, come il prototipo («Collega a una
/// nota…»). Chi premeva Ctrl K per altro vede che sta scrivendo un link, e
/// Esc lo lascia lì da togliere con un altro Ctrl K.
export function openLinkChoice(view: EditorView): boolean {
  const { main } = view.state.selection;
  if (main.empty && view.state.doc.sliceString(main.head - 2, main.head + 2) === "[[]]") startCompletion(view);
  return true;
}
/// Ctrl K in Sorgente: il wikilink attorno alla selezione, alla parola o al
/// cursore, mai altrove; sul `[[]]` vuoto la scelta della nota.
export function linkInSource(view: EditorView): boolean {
  return prose(toggleWikilink)(view) && openLinkChoice(view);
}
/// L'incorporamento: un wikilink con il `!` davanti.
export const toggleEmbed = perBlock(toggleWrap("![[", "]]"), false);
/// I delimitatori dichiarati dalle regole ufficiali (`fub:highlight`,
/// `fub:comments`) e il math in riga: stessa meccanica del grassetto.
export const toggleHighlight = toggleFormat("highlight");
/// Il commento si chiude nel suo paragrafo: una scelta che ne attraversa più
/// d'uno ha i suoi segni in ognuno, o niente resterebbe nascosto.
const commentOnce = toggleWrap("%%", "%%", commentEdit);
const commentEach = perBlock(commentOnce);
export const toggleComment: StateCommand = (target) => {
  const { doc, selection } = target.state;
  const across = selection.ranges.some((range) => doc.sliceString(range.from, range.to).trim().includes("\n"));
  return (across ? commentEach : commentOnce)(target);
};
export const toggleInlineMath = perBlock(toggleWrap("$"), false);

// ── Liste ────────────────────────────────────────────────────────────────────

// La lettura di una voce di lista **non sta più qui**: sta in
// `rules/sintassi.ts`, che è il posto unico in cui la shell riconosce sintassi
// (§4.4, decisione 0115). Stava scritto due volte — qui per i gesti, in
// `livepreview.ts` per la casella — e le due non erano d'accordo: su
// `> - [ ] x` la vivi preview disegnava una checkbox e questo file leggeva una
// citazione, quindi `Mod-Enter` non la spuntava; su `-  [ ] x` (due spazi) la
// vivi preview vedeva una todo e questo file un bullet.

// ── Il recinto che si chiude da solo ─────────────────────────────────────────

const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/// Il recinto aperto e non chiuso alla fine delle righe `[from, to]`, partendo
/// fuori da ogni recinto; `null` se a `to` si è fuori.
function openFenceAfter(state: EditorState, from: number, to: number): { char: string; length: number } | null {
  let open: { char: string; length: number } | null = null;
  for (let number = from; number <= to; number++) {
    const text = state.doc.line(number).text;
    if (!open) {
      const found = FENCE_OPEN.exec(text);
      if (found && !(found[2]![0] === "`" && found[3]!.includes("`"))) open = { char: found[2]![0]!, length: found[2]!.length };
    } else {
      const found = FENCE_CLOSE.exec(text);
      if (found && found[1]![0] === open.char && found[1]!.length >= open.length) open = null;
    }
  }
  return open;
}

/// `Invio` a fine della riga ` ```lingua ` (o `~~~`) di un recinto senza
/// chiusura: scrive la riga vuota e il recinto che lo chiude, e mette il
/// cursore in mezzo. Senza chiusura vuol dire che i recinti dopo di lui si
/// chiudono fra loro: un recinto più avanti nel file appartiene al suo blocco,
/// non a questo.
export const closeFenceEnter: StateCommand = ({ state, dispatch }) => {
  const range = state.selection.main;
  if (state.readOnly || state.selection.ranges.length > 1 || !range.empty) return false;
  const line = state.doc.lineAt(range.head);
  if (range.head !== line.to) return false;
  const found = FENCE_OPEN.exec(line.text);
  if (!found || (found[2]![0] === "`" && found[3]!.includes("`"))) return false;
  // La riga apre soltanto fuori da un recinto, e resta aperta soltanto se
  // quelli dopo si chiudono fra loro.
  if (line.number > 1 && openFenceAfter(state, 1, line.number - 1)) return false;
  if (line.number < state.doc.lines && openFenceAfter(state, line.number + 1, state.doc.lines)) return false;
  const indent = found[1]!;
  const fence = found[2]![0]!.repeat(found[2]!.length);
  dispatch(state.update({
    changes: { from: line.to, insert: withLineBreaks(state, `\n${indent}\n${indent}${fence}`) },
    selection: { anchor: line.to + 1 + indent.length },
    scrollIntoView: true,
    userEvent: "input",
  }));
  return true;
};

/// La chiusura di un recinto scritta a mano sulla riga subito sopra la sua
/// chiusura, quella che `closeFenceEnter` (o il «/») ha già messo: la battuta
/// che completa ` ``` ` scavalca la chiusura che c'è, come `]` scavalca la
/// parentesi chiusa da sé. La riga scritta se ne va e il cursore va in fondo
/// alla chiusura: resta un recinto solo, e Invio esce dal blocco. Senza, la
/// chiusura di prima apriva un secondo recinto vuoto (IMP-6107).
export function fenceCloseSkip(state: EditorState, from: number, to: number, typed: string): TransactionSpec | null {
  if (from !== to || (typed !== "`" && typed !== "~")) return null;
  const line = state.doc.lineAt(from);
  if (from !== line.to || line.number === 1 || line.number === state.doc.lines) return null;
  const written = FENCE_CLOSE.exec(line.text + typed);
  const next = state.doc.line(line.number + 1);
  const below = FENCE_CLOSE.exec(next.text);
  if (!written || !below || written[1] !== below[1]) return null;
  // La riga sta nel corpo di un recinto che questa chiusura chiude, e la
  // chiusura di sotto è la sua.
  const open = openFenceAfter(state, 1, line.number - 1);
  if (!open || written[1]![0] !== open.char || written[1]!.length < open.length) return null;
  return {
    changes: { from: line.from, to: next.from },
    selection: { anchor: next.to - (next.from - line.from) },
    scrollIntoView: true,
    userEvent: "input.type",
  };
}

/// `Enter` dentro una lista: continua la voce (il testo dopo il cursore scende
/// sulla riga nuova), rinumera le numerate a valle, e su una voce vuota toglie
/// il marcatore chiudendo la lista. Fuori dalle liste — o con una selezione,
/// o col cursore ancora dentro il marcatore — restituisce `false`: lì l'Enter
/// di default fa già la cosa giusta.
export const smartListEnter: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly || !state.facet(smartLists)) return false;
  const owned: { line: Line; item: ListEntry }[] = [];
  const splits = new Map<number, number>();
  const emptied = new Set<number>();
  for (const range of state.selection.ranges) {
    if (!range.empty || isStrictlyInsideCode(state, range.head)) return false;
    const line = state.doc.lineAt(range.head);
    const item = listItem(line.text);
    if (!item || range.head < line.from + item.markerEnd) return false;
    owned.push({ line, item });
    if (item.content.trim() === "") emptied.add(line.number);
    else if (item.kind === "ordered") splits.set(line.number, (splits.get(line.number) ?? 0) + 1);
  }

  // Ogni tratta numerata ha un solo piano, compresi più cursori sulla stessa
  // voce. Una riga svuotata interrompe la tratta prima della rinumerazione.
  const numbered = new Map<number, { line: Line; item: ListEntry; number: number }>();
  for (const { line, item } of owned) {
    if (item.kind !== "ordered" || emptied.has(line.number) || numbered.has(line.number)) continue;
    let expected = item.number!;
    for (let n = line.number; n <= state.doc.lines; n++) {
      const row = n === line.number ? line : state.doc.line(n);
      const entry = n === line.number ? item : listItem(row.text);
      // Una lista larga continua oltre le righe vuote, e la voce oltre le sue
      // righe rientrate: si cercano le voci sorelle, non soltanto la riga dopo.
      const body = row.text.slice(item.quote.length);
      if (row.text.startsWith(item.quote) && (!entry || entry.kind === "quote") && !emptied.has(n)) {
        if (body.trim() === "" || /^\s*/.exec(body)![0].length > item.indent.length) continue;
      }
      if (!entry || entry.quote !== item.quote || emptied.has(n)) break;
      if (entry.indent.length > item.indent.length) continue;
      if (entry.indent.length < item.indent.length || entry.kind !== "ordered") break;
      numbered.set(n, { line: row, item: entry, number: expected });
      expected += 1 + (splits.get(n) ?? 0);
    }
  }

  const edits: { from: number; to?: number; insert?: string }[] = [];
  for (const { line, item, number } of numbered.values()) {
    if (item.number === number) continue;
    const start = item.quote.length + item.indent.length;
    edits.push({
      from: line.from + start,
      to: line.from + line.text.indexOf(item.bullet, start),
      insert: String(number),
    });
  }
  const inserted = new Map<number, number>();
  const removed = new Set<number>();
  const outdented: number[] = [];
  for (let index = 0; index < owned.length; index++) {
    const { line, item } = owned[index];
    if (emptied.has(line.number)) {
      if (!removed.has(line.number)) {
        const parent = item.kind === "quote" ? null : parentItem(state, line, item);
        if (parent) {
          // Una voce annidata vuota sale di un livello: diventa la sorella
          // della voce che la conteneva, col suo marcatore.
          edits.push({ from: line.from + item.quote.length, to: line.to, insert: nextMarker(parent).slice(parent.quote.length) });
          outdented.push(line.number);
        } else {
          // Una citazione vuota scende di un livello (`> > ` → `> `, `> ` → la
          // riga nuda); una voce vuota esce dall'elenco e resta nella sua
          // citazione, se c'è.
          const outer = item.kind === "quote" ? item.quote.replace(/\s*>\s?$/, "") : item.quote.trimEnd();
          edits.push({ from: line.from, to: line.to, insert: leaveBlock(state, line, outer) });
        }
        removed.add(line.number);
      }
      continue;
    }
    const count = inserted.get(line.number) ?? 0;
    const entry = item.kind === "ordered"
      ? { ...item, number: numbered.get(line.number)!.number + count }
      : item;
    edits.push({ from: state.selection.ranges[index].head, insert: state.lineBreak + nextMarker(entry) });
    inserted.set(line.number, count + 1);
  }
  edits.sort((a, b) => a.from - b.from);
  const changes = state.changes(edits);
  // Una voce salita in un elenco numerato prende il suo numero, e le sorelle
  // dopo di lei si rinumerano.
  const after = changes.apply(state.doc);
  const renumber = renumberChanges(
    after,
    outdented.map((n) => ({ line: after.lineAt(changes.mapPos(state.doc.line(n).from, 1)).number })),
  );
  dispatch(state.update({
    changes,
    selection: EditorSelection.create(
      state.selection.ranges.map((range) => EditorSelection.cursor(changes.mapPos(range.head, 1))),
      state.selection.mainIndex,
    ),
    scrollIntoView: true,
    userEvent: "input",
  }, ...(renumber.length ? [{ changes: renumber, sequential: true }] : [])));
  return true;
};

/// La voce che contiene `item` (una voce annidata), cercata verso l'alto
/// nella stessa citazione: la prima voce meno rientrata. Una riga di testo
/// meno rientrata, o una citazione diversa, dice che la voce non ha genitore.
function parentItem(state: EditorState, line: Line, item: ListEntry): ListEntry | null {
  if (item.indent === "") return null;
  for (let n = line.number - 1; n >= 1; n--) {
    const text = state.doc.line(n).text;
    if (!text.startsWith(item.quote)) return null;
    const body = text.slice(item.quote.length);
    if (body.trim() === "") continue;
    const entry = listItem(text);
    if (entry && entry.kind !== "quote" && entry.quote === item.quote) {
      if (entry.indent.length < item.indent.length) return entry;
      continue;
    }
    if (/^\s*/.exec(body)![0].length < item.indent.length) return null;
  }
  return null;
}

/// La riga che prende il posto di una voce o di una citazione vuota quando
/// Invio ne esce, nel livello `outer` (il prefisso di citazione che resta,
/// `""` fuori da ogni citazione). Una riga vuota la separa da ciò che sta
/// sopra: senza, il testo scritto dopo sarebbe una riga pigra della voce o
/// della citazione, e resterebbe dentro di loro (CommonMark). Se la riga sopra
/// è già vuota, non serve.
function leaveBlock(state: EditorState, line: Line, outer: string): string {
  const here = outer === "" ? "" : `${outer} `;
  if (line.number === 1 || /^[\s>]*$/.test(state.doc.line(line.number - 1).text)) return here;
  return `${outer}${state.lineBreak}${here}`;
}

/// Le righe toccate dalla selezione, una volta sola ciascuna. Un capolinea
/// posato esattamente a inizio riga non "seleziona" quella riga: è la stessa
/// convenzione dei comandi di riga di CodeMirror.
export function selectedLines(state: EditorState): Line[] {
  const lines: Line[] = [];
  let last = 0;
  for (const range of state.selection.ranges) {
    const fromLine = state.doc.lineAt(range.from).number;
    const toL = state.doc.lineAt(range.to);
    let toLine = toL.number;
    if (!range.empty && range.to === toL.from) toLine -= 1;
    for (let n = Math.max(fromLine, last + 1); n <= toLine; n++) {
      lines.push(state.doc.line(n));
      last = n;
    }
  }
  return lines;
}

/// `Tab` su voci di lista: un livello in più a ogni riga selezionata che sia
/// una voce. Fuori dalle liste → `false`, e il Tab cade sul binding di default
/// (l'`indentWithTab` già montato nell'engine).
export const indentListItem: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const lines = selectedLines(state)
    .map((l) => ({ line: l, item: listItem(l.text) }))
    // Una citazione nuda non è una voce: gli spazi dopo il `>` non la
    // rientrano, e al secondo Tab ne farebbero un blocco di codice.
    .filter((entry): entry is { line: Line; item: ListEntry } => entry.item !== null && entry.item.kind !== "quote");
  if (lines.length === 0) return false;
  const unit = state.facet(indentUnit);
  dispatch(
    state.update({
      changes: lines.map(({ line, item }) => ({ from: line.from + item.quote.length, insert: unit })),
      scrollIntoView: true,
      userEvent: "input.indent",
    }),
  );
  return true;
};

/// `Tab` su una selezione con una riga di citazione e senza voci di lista: il
/// tasto si ferma qui senza scrivere. Il rientro di serie va davanti al `>`, e
/// alla seconda battuta farebbe della citazione, o di una colonna, un blocco di
/// codice; basta una riga vuota fra due citazioni per arrivarci.
export const holdQuoteIndent: StateCommand = ({ state }) =>
  !state.readOnly && selectedLines(state).some((line) => listItem(line.text)?.kind === "quote");

/// Quanto togliere dall'inizio riga per salire di un livello: l'unità
/// configurata se c'è, altrimenti un tab, altrimenti gli spazi che restano.
function dedentWidth(text: string, unit: string): number {
  if (text.startsWith(unit)) return unit.length;
  if (text.startsWith("\t")) return 1;
  let n = 0;
  while (n < unit.length && text.charAt(n) === " ") n += 1;
  return n;
}

/// `Shift-Tab`, speculare a `indentListItem`. Una voce già a filo del margine
/// resta com'è ma la battuta conta come gestita: de-indentare una lista non
export const dedentListItem: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const lines = selectedLines(state)
    .map((l) => ({ line: l, item: listItem(l.text) }))
    .filter((entry): entry is { line: Line; item: ListEntry } => entry.item !== null);
  if (lines.length === 0) return false;
  const unit = state.facet(indentUnit);
  const changes: ChangeSpec[] = [];
  for (const { line, item } of lines) {
    const width = dedentWidth(line.text.slice(item.quote.length), unit);
    if (width > 0) changes.push({ from: line.from + item.quote.length, to: line.from + item.quote.length + width });
  }
  dispatch(state.update({ changes, scrollIntoView: true, userEvent: "delete.dedent" }));
  return true;
};

/// `Mod-Enter`: spunta/s-spunta le todo delle righe selezionate; una voce di
/// lista senza checkbox la guadagna, non spuntata. Righe che non sono voci
///
/// Un compito ricorrente (`🔁`) che si spunta fa nascere il successivo nella
/// stessa transazione (`task-toggle.ts`). Il bersaglio non si destruttura:
/// con una ricorrenza la transazione parte dopo la risposta della regola, e
/// lo stato si rilegge allora.
export const toggleCheckbox: StateCommand = (target) => {
  const state = target.state;
  if (state.readOnly) return false;
  const boxes: TaskSymbolEdit[] = [];
  const added: ChangeSpec[] = [];
  for (const l of selectedLines(state)) {
    const item = listItem(l.text);
    if (!item || item.kind === "quote") continue;
    if (item.symbol !== null) {
      // Il simbolo sta fra le parentesi, e `boxFrom` dice dove sono: leggerlo
      // contando all'indietro dal marcatore presupponeva che la casella fosse
      // sempre `[x] ` di quattro caratteri, che a fine riga è falso.
      const box = l.from + item.boxFrom;
      boxes.push({ symbol: box + 1, insert: taskChecked(item.symbol) ? " " : "x" });
    } else {
      added.push({ from: l.from + item.markerEnd, insert: "[ ] " });
    }
  }
  if (boxes.length === 0 && added.length === 0) return false;
  dispatchTaskToggles(target, boxes, { scrollIntoView: true, userEvent: "input" }, added);
  return true;
};

/// `Mod-Shift-8/7`: le righe selezionate diventano elenco puntato/numerato.
/// Toggle: se lo sono già *tutte*, i marcatori si tolgono. La conversione da
/// un tipo all'altro sostituisce solo pallino/numero e conserva la checkbox
/// (una todo resta una todo); le righe vuote in mezzo si saltano. Una riga
/// sola, anche vuota, diventa voce: dal «/» su una riga nuova l'elenco nasce
/// lì, col cursore dopo il segno (IMP-6104).
function setListKind(kind: "bullet" | "ordered"): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly || touchesHeader(state)) return false;
    const selected = selectedLines(state);
    const lines = selected.length > 1 ? selected.filter((l) => l.text.trim() !== "" && !isAddressLine(l.text)) : selected;
    if (lines.length === 0) return false;
    const items = lines.map((l) => listItem(l.text));
    const allSame = items.every((it) => it !== null && it.kind === kind);
    const changes: ChangeSpec[] = [];
    let n = 1;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const it = items[i];
      if (allSame) {
        changes.push({ from: l.from + it!.quote.length + it!.indent.length, to: l.from + it!.markerEnd });
        continue;
      }
      const marker = kind === "bullet" ? "- " : `${n}. `;
      n += 1;
      if (it) {
        // La checkbox sopravvive: si sostituisce fino a **dove comincia la
        // casella**, che è un fatto letto, non i quattro caratteri che si
        // presumeva avesse sempre.
        const end = it.symbol !== null ? l.from + it.boxFrom : l.from + it.markerEnd;
        changes.push({ from: l.from + it.quote.length + it.indent.length, to: end, insert: marker });
      } else {
        const indentLen = /^\s*/.exec(l.text)![0].length;
        changes.push({ from: l.from + indentLen, insert: marker });
      }
    }
    // Un cursore dove nasce il segno va dopo di lui, pronto a scrivere la
    // voce; una selezione si sposta con le modifiche come sempre.
    const set = state.changes(changes);
    const selection = EditorSelection.create(
      state.selection.ranges.map((range) => (range.empty ? EditorSelection.cursor(set.mapPos(range.head, 1)) : range.map(set))),
      state.selection.mainIndex,
    );
    dispatch(state.update({ changes: set, selection, scrollIntoView: true, userEvent: "input" }));
    return true;
  };
}

export const toggleBulletList = setListKind("bullet");
export const toggleOrderedList = setListKind("ordered");

// ── Tabelle GFM ──────────────────────────────────────────────────────────────

type TableAction =
  | { kind: "insertRow"; side: "before" | "after" }
  | { kind: "deleteRow" | "moveRow"; direction?: -1 | 1 }
  | { kind: "sortRows"; direction: -1 | 1 }
  | { kind: "insertColumn"; side: "before" | "after" }
  | { kind: "deleteColumn" | "moveColumn"; direction?: -1 | 1 }
  | { kind: "sortColumns"; direction: -1 | 1 };

/// I segni di citazione davanti a una riga di tabella.
const QUOTE_LEAD = /^(?:[ \t]*>)+/;

/// The pipe positions belong to the source, not to the rendered cells. In
/// particular, an escaped pipe is data, including when preceded by \\. The
/// quote marks before the row belong to its prefix.
function tableCells(text: string): { cells: string[]; starts: number[]; prefix: string; suffix: string } {
  const parts: string[] = [];
  const starts: number[] = [];
  const lead = QUOTE_LEAD.exec(text)?.[0].length ?? 0;
  let start = lead;
  for (let i = lead; i < text.length; i++) {
    if (text[i] !== "|") continue;
    let slashes = 0;
    for (let j = i - 1; j >= 0 && text[j] === "\\"; j--) slashes++;
    if (slashes % 2) continue;
    parts.push(text.slice(start, i));
    starts.push(start);
    start = i + 1;
  }
  parts.push(text.slice(start));
  starts.push(start);
  const left = parts.length > 1 && parts[0]!.trim() === "";
  const right = parts.length > 1 && parts[parts.length - 1]!.trim() === "";
  const first = left ? 1 : 0;
  const last = right ? parts.length - 1 : parts.length;
  return {
    cells: parts.slice(first, last),
    starts: starts.slice(first, last),
    prefix: text.slice(0, lead) + (left ? `${parts[0]}|` : ""),
    suffix: right ? `|${parts[parts.length - 1]}` : "",
  };
}

function tableLine(cells: string[], source: string): string {
  const { prefix, suffix } = tableCells(source);
  return `${prefix}${cells.join("|")}${suffix}`;
}

/// Il nodo in `pos` per un comando di tabella. In fondo all'ultima riga la
/// tabella sta a sinistra del cursore.
function tableNode(state: EditorState, pos: number): SyntaxNode {
  const resolve = (side: 1 | -1): SyntaxNode => {
    let node = syntaxTree(state).resolve(Math.min(pos, state.doc.length), side);
    while (node.name !== "Table" && node.parent) node = node.parent;
    return node;
  };
  const after = resolve(1);
  return after.name === "Table" ? after : resolve(-1);
}

function tableCommand(action: TableAction): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    let table: SyntaxNodeRef | null = null;
    const rows = new Set<number>();
    const columns = new Set<number>();
    for (const range of state.selection.ranges) {
      const node = tableNode(state, range.from);
      if (node.name !== "Table" || (table && (table.from !== node.from || table.to !== node.to))) return false;
      if (range.from < node.from || range.to > node.to) return false;
      table = node;
      const line = state.doc.lineAt(Math.min(range.head, node.to));
      const firstLine = state.doc.lineAt(node.from).number;
      const index = line.number - firstLine;
      if (index < 0 || line.from > node.to) return false;
      const endLine = state.doc.lineAt(range.to);
      const endIndex = endLine.number - firstLine -
        (!range.empty && range.to === endLine.from ? 1 : 0);
      const startIndex = state.doc.lineAt(range.from).number - firstLine;
      if ((action.kind === "deleteRow" || action.kind === "moveRow") && startIndex === 0) return false;
      for (let row = startIndex; row <= endIndex; row++) {
        if (row >= 2) rows.add(row);
      }
      const parsed = tableCells(line.text);
      if (!parsed.cells.length) return false;
      const relative = range.head - line.from;
      let column = parsed.starts.findIndex((start, i) =>
        relative >= start && relative <= start + parsed.cells[i]!.length
      );
      if (column < 0) column = relative < parsed.starts[0]! ? 0 : parsed.cells.length - 1;
      columns.add(column);
    }
    if (!table) return false;
    const first = state.doc.lineAt(table.from);
    const last = state.doc.lineAt(table.to);
    const lines = Array.from(
      { length: last.number - first.number + 1 },
      (_, i) => state.doc.line(first.number + i).text,
    );
    if (lines.length < 2 || !table.node.getChild("TableHeader") || !table.node.getChild("TableDelimiter")) return false;
    const width = tableCells(lines[0]!).cells.length;
    if (!width || lines.some((line) => tableCells(line).cells.length !== width)) return false;
    const targets = [...rows].sort((a, b) => a - b);
    const cols = [...columns].sort((a, b) => a - b);
    switch (action.kind) {
      case "insertRow": {
        // A header cursor inserts in the body; the delimiter never moves.
        for (const index of targets.length ? targets.reverse() : [2]) {
          const at = targets.length ? index + (action.side === "after" ? 1 : 0) : 2;
          const template = lines[Math.min(Math.max(at, 2), lines.length - 1)] ?? lines[0]!;
          lines.splice(Math.max(2, at), 0, tableLine(Array(width).fill(" "), template));
        }
        break;
      }
      case "deleteRow":
        if (!targets.length) return false;
        for (const index of targets.reverse()) lines.splice(index, 1);
        break;
      case "moveRow": {
        if (!targets.length) return false;
        const chosen = new Set(targets);
        const direction = action.direction ?? -1;
        const indices = direction < 0 ? targets : targets.reverse();
        let moved = false;
        for (const index of indices) {
          const neighbor = index + direction;
          if (neighbor < 2 || neighbor >= lines.length || chosen.has(neighbor)) continue;
          [lines[index], lines[neighbor]] = [lines[neighbor]!, lines[index]!];
          chosen.delete(index);
          chosen.add(neighbor);
          moved = true;
        }
        if (!moved) return false;
        break;
      }
      case "sortRows": {
        const col = cols[0] ?? 0;
        const body = lines.slice(2);
        const language = declaredLanguage(state.doc) ?? resolvedLanguage();
        // Lo stesso ordine della griglia: in Sorgente non cambia.
        const order = cellOrder(body.map((line) => tableCells(line).cells[col]!), action.direction, language);
        lines.splice(2, body.length, ...order.map((index) => body[index]!));
        break;
      }
      case "sortColumns": {
        const headings = tableCells(lines[0]!).cells;
        const order = Array.from({ length: width }, (_, index) => index);
        order.sort((a, b) =>
          action.direction * headings[a]!.trim().localeCompare(
            headings[b]!.trim(), undefined, { numeric: true },
          ) || a - b
        );
        for (let i = 0; i < lines.length; i++) {
          const source = lines[i]!;
          const cells = tableCells(source).cells;
          lines[i] = tableLine(order.map((index) => cells[index]!), source);
        }
        break;
      }
      case "insertColumn":
      case "deleteColumn":
      case "moveColumn": {
        if (action.kind === "deleteColumn" && cols.length >= width) return false;
        let touched = false;
        for (let i = 0; i < lines.length; i++) {
          const original = lines[i]!;
          const cells = tableCells(original).cells;
          if (action.kind === "insertColumn") {
            for (const col of [...cols].reverse()) {
              cells.splice(col + (action.side === "after" ? 1 : 0), 0, i === 1 ? " --- " : " ");
              touched = true;
            }
          } else if (action.kind === "deleteColumn") {
            for (const col of [...cols].reverse()) cells.splice(col, 1);
            touched = true;
          } else {
            const direction = action.direction ?? -1;
            const chosen = new Set(cols);
            for (const col of direction < 0 ? cols : [...cols].reverse()) {
              const neighbor = col + direction;
              if (neighbor < 0 || neighbor >= width || chosen.has(neighbor)) continue;
              [cells[col], cells[neighbor]] = [cells[neighbor]!, cells[col]!];
              chosen.delete(col);
              chosen.add(neighbor);
              touched = true;
            }
          }
          lines[i] = tableLine(cells, original);
        }
        if (!touched) return false;
        break;
      }
    }
    const insert = lines.join(state.lineBreak);
    if (insert === fileText(state, first.from, last.to)) return false;
    dispatch(state.update({
      changes: { from: first.from, to: last.to, insert },
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  };
}

export const insertTableRow = (side: "before" | "after" = "after") => tableCommand({ kind: "insertRow", side });
export const deleteTableRow = tableCommand({ kind: "deleteRow" });
export const moveTableRow = (direction: -1 | 1) => tableCommand({ kind: "moveRow", direction });
export const sortTableRows = (direction: -1 | 1 = 1) => tableCommand({ kind: "sortRows", direction });
export const insertTableColumn = (side: "before" | "after" = "after") => tableCommand({ kind: "insertColumn", side });
export const deleteTableColumn = tableCommand({ kind: "deleteColumn" });
export const moveTableColumn = (direction: -1 | 1) => tableCommand({ kind: "moveColumn", direction });
export const sortTableColumns = (direction: -1 | 1 = 1) => tableCommand({ kind: "sortColumns", direction });

// ── Auto-pair dei marcatori ──────────────────────────────────────────────────

/// Cosa fare al posto della battuta: `insert` la sostituisce (col cursore a
/// `cursor` code unit dall'inizio dell'inserito), `skip` lascia il cursore oltre
/// il carattere già presente, `absorb` prende la battuta senza scrivere niente
/// (il carattere c'è già, prima del cursore), `null` lascia l'inserimento
/// normale.
export type PairDecision =
  | { action: "insert"; text: string; cursor: number }
  | { action: "skip" }
  | { action: "absorb" };

/// La decisione dell'auto-pair, separata dalla view così si testa a secco.
/// Copre `[[`→`]]`, `==` e `$$`; il singolo `*` e il singolo `$` non si
/// auto-chiudono apposta —
/// nel testo normale lo si digita di continuo, e una chiusura automatica
/// sarebbe più danno che aiuto.
export function autoPairDecision(
  state: EditorState,
  from: number,
  to: number,
  typed: string,
): PairDecision | null {
  // Solo battute singole a selezione vuota: incolla e IME non si toccano.
  if (from !== to || typed.length !== 1) return null;
  // Tutti i marker gestiti sotto sono sintassi Markdown: dentro il codice
  // prevale il confine del parser, non il carattere appena battuto.
  if (isStrictlyInsideCode(state, from)) return null;
  const next = (n: number) => state.doc.sliceString(from, from + n);
  const prev = (n: number) => state.doc.sliceString(Math.max(0, from - n), from);
  switch (typed) {
    case "[":
      // `[[` → chiudi subito con `]]`, se una chiusura non è già lì davanti.
      // Le `]` già davanti contano: la prima `[` l'ha quasi sempre chiusa
      // `closeBrackets` del motore (`[|]`), e aggiungerne due ne lasciava tre.
      if (prev(1) !== "[" || next(2) === "]]") return null;
      return { action: "insert", text: next(1) === "]" ? "[]" : "[]]", cursor: 1 };
    case "]":
      // Davanti a una `]` già presente si scavalca invece di raddoppiare.
      if (next(1) === "]") return { action: "skip" };
      // La `]` della casella appena chiusa: `- [` si chiude da sé con `]`, lo
      // spazio fa della riga una voce da fare e il cursore esce dalla casella
      // nascosta (`block-prefix.ts`). Chi scrive `- [ ] ` a mano batte poi la
      // sua `]`, che è quella già scritta: non diventa `- [ ]]`.
      return closesTaskBox(state.doc.sliceString(state.doc.lineAt(from).from, from)) ? { action: "absorb" } : null;
    case "=":
      if (next(1) === "=" && (prev(1) === "=" || next(2) === "==")) return { action: "skip" };
      // `==` → chiudi con `==`, ma senza allungare corse di `=` già più lunghe.
      const line = state.doc.lineAt(from);
      const beforeMarker = state.doc.sliceString(line.from, Math.max(line.from, from - 1));
      if (prev(1) === "=" && beforeMarker.trim() === "") return null;
      if (prev(1) === "=" && prev(2) !== "==" && next(1) !== "=") {
        return { action: "insert", text: "===", cursor: 1 };
      }
      return null;
    case "$": {
      // Un `$` da solo non si chiude: nel testo è quasi sempre una valuta
      // («5$ al mese», «costa $5»), e una chiusura automatica ne fa una formula.
      const line = state.doc.lineAt(from);
      const before = state.doc.sliceString(line.from, from);
      // `$$` a inizio riga apre il math a blocco: `$$|$$`.
      if (before.trim() === "$" && next(1) !== "$") return { action: "insert", text: "$$$", cursor: 1 };
      // Si scavalca solo la `$` che chiude una formula già aperta sulla riga:
      // l'ultima `$` prima del cursore apre se è seguita subito da un
      // carattere non bianco (`$x`), come vuole la sintassi del math in riga.
      const last = before.lastIndexOf("$");
      const open = last >= 0 && before[last - 1] !== "\\" && /\S/.test(before[last + 1] ?? " ");
      if (next(1) === "$" && open) return { action: "skip" };
      // La seconda `$` della chiusura di un blocco scritto su una riga
      // (`$$x$|$`): scavalca anche lei, invece di lasciarne una in più.
      const block = /^[ \t]*\$\$/.exec(before);
      if (next(1) === "$" && block && before.length > block[0].length + 1 && before.endsWith("$")
        && !before.endsWith("\\$") && state.doc.sliceString(from, line.to).trim() === "$") return { action: "skip" };
      return null;
    }
  }
  return null;
}

/// Il testo prima del cursore finisce con la casella di una voce: `- [ ]`,
/// `1. [x]`, `> - [ ]`.
function closesTaskBox(before: string): boolean {
  const entry = listItem(before);
  return entry !== null && entry.kind !== "quote" && entry.symbol !== null && entry.boxTo === before.length;
}

/// Le scorciatoie di Notion a inizio riga: `[]` e spazio diventano una voce da
/// fare, `[x]` e spazio una voce fatta (anche `[|]`, chiuso da sé dalle
/// parentesi). Soltanto fuori dal codice; il risultato sostituisce la riga.
export function taskShortcut(state: EditorState, from: number, to: number, typed: string): ChangeSpec & { from: number; to: number; insert: string } | null {
  if (typed !== " " || from !== to || isStrictlyInsideCode(state, from)) return null;
  const line = state.doc.lineAt(from);
  const before = state.doc.sliceString(line.from, from);
  const after = state.doc.sliceString(from, line.to);
  const closed = /^([ \t]*)\[([xX]?)\]$/.exec(before);
  const open = /^([ \t]*)\[$/.exec(before);
  const shape = closed && after === "" ? { indent: closed[1]!, done: closed[2] !== "" }
    : open && after === "]" ? { indent: open[1]!, done: false }
    : null;
  if (!shape) return null;
  return { from: line.from, to: line.to, insert: `${shape.indent}- [${shape.done ? "x" : " "}] ` };
}

// L'unico punto del modulo che tocca la view: applica la decisione presa
// sopra. `from + text.length` per lo skip = subito oltre il carattere gemello
// già presente (le battute qui sono sempre singole).
const autoPair = EditorView.inputHandler.of((view, from, to, text) => {
  if (view.state.selection.ranges.length > 1) return false;
  // `[]` e spazio: prima lo spazio, poi la voce, così un annulla torna a `[] `.
  const task = taskShortcut(view.state, from, to, text);
  if (task) {
    view.dispatch({ changes: { from, insert: " " }, selection: { anchor: from + 1 }, userEvent: "input.type" });
    const line = view.state.doc.lineAt(from);
    view.dispatch({
      changes: { from: line.from, to: line.to, insert: task.insert },
      selection: { anchor: line.from + task.insert.length },
      annotations: isolateHistory.of("before"),
      scrollIntoView: true,
      userEvent: "input.complete",
    });
    return true;
  }
  const fence = fenceCloseSkip(view.state, from, to, text);
  if (fence) {
    view.dispatch(fence);
    return true;
  }
  const decision = autoPairDecision(view.state, from, to, text);
  if (decision === null) return false;
  view.dispatch(
    decision.action === "absorb"
      // Una transazione anche senza modifiche: il DOM ha già la battuta, e
      // l'aggiornamento lo riporta al documento.
      ? { selection: { anchor: from }, scrollIntoView: true, userEvent: "input.type" }
      : decision.action === "skip"
      ? { selection: { anchor: from + text.length }, scrollIntoView: true, userEvent: "input.type" }
      : {
          changes: { from, to, insert: decision.text },
          selection: { anchor: from + decision.cursor },
          scrollIntoView: true,
          userEvent: "input.type",
        },
  );
  return true;
});

// ── Il pacchetto ─────────────────────────────────────────────────────────────

/// Un gesto di prosa: dentro il codice il testo è letterale, e l'accordo passa
/// la mano come il pulsante della stessa azione, che lì è spento
/// (`markdownActionState`). Il Tab nel codice rientra il codice, non la voce.
export function prose(command: StateCommand): StateCommand {
  const run = besideAddress(command);
  return (target) => !isStrictlyInsideCode(target.state, target.state.selection.main.head) && run(target);
}

/// Le due righe `---` che aprono e chiudono la testata del frontmatter: sono il
/// suo confine. Senza frontmatter, l'insieme è vuoto.
function headerDelimiters(doc: Text): Set<number> {
  const range = frontmatterRange(doc);
  return new Set(range ? [1, doc.lineAt(range.to - 1).number] : []);
}

/// La selezione tocca le righe della testata. Lì un titolo, un elenco o un
/// recinto riscriverebbe lo YAML, e con lui le proprietà della nota. Un cursore
/// in cima alla nota, o dove la testata copre lo YAML, non la tocca: l'azione
/// scende da sé nel testo che si vede (`belowTitle`).
export function touchesHeader(state: EditorState): boolean {
  const range = frontmatterRange(state.doc);
  const { main, ranges } = state.selection;
  if (ranges.length === 1 && main.empty && (main.head === 0 || belowTitle(state))) return false;
  return range !== null && state.selection.ranges.some((each) => each.from <= state.doc.lineAt(range.to - 1).to);
}

/// Alt-↑/↓ porterebbe una riga dentro la testata o fuori da essa, oppure
/// sposterebbe una delle sue due righe `---`.
export function movesHeader(state: EditorState, dir: -1 | 1): boolean {
  const delimiters = headerDelimiters(state.doc);
  if (delimiters.size === 0) return false;
  return selectedLines(state).some((line) => delimiters.has(line.number) || delimiters.has(line.number + dir));
}

/// Mod-d non copia una riga `---`: la copia farebbe una seconda testata. Le
/// proprietà della testata si copiano come ogni altra riga.
function copiesHeader(state: EditorState): boolean {
  const delimiters = headerDelimiters(state.doc);
  return selectedLines(state).some((line) => delimiters.has(line.number));
}

/// Un comando del testo che la testata non deve subire: se la mossa la
/// toccherebbe non fa niente, e il tasto si ferma lì, come le voci di proprietà
/// ai bordi del frontmatter.
export function keepingHeader(run: (view: EditorView) => boolean, touches: (state: EditorState) => boolean): (view: EditorView) => boolean {
  return (view) => (!view.state.readOnly && touches(view.state) ? true : run(view));
}

/// Il comando che `textKeymap` dà a un accordo: la guardia lo avvolge senza
/// copiarlo.
function textCommand(key: string): (view: EditorView) => boolean {
  const run = textKeymap.find((binding) => binding.key === key)?.run;
  if (!run) throw new Error(`il testo non ha l'accordo ${key}`);
  return run;
}

/// Gli accordi specifici del profilo Markdown, senza quelli della meccanica
/// condivisa.
const markdownKeymapPrefix: KeyBinding[] = [
  { key: "Mod-b", run: prose(toggleBold) },
  { key: "Mod-i", run: prose(toggleItalic) },
  { key: "Mod-Shift-x", run: prose(toggleStrikethrough) },
  // Come in Word: sopra l'annulla della selezione di CodeMirror.
  { key: "Mod-u", run: prose(toggleUnderline) },
  { key: "Mod-`", run: besideAddress(toggleInlineCode) },
  { key: "Mod-k", run: linkInSource },
  { key: "Enter", run: closeFenceEnter },
  { key: "Enter", run: smartListEnter },
  { key: "Mod-Enter", run: prose(toggleCheckbox) },
  // Nelle colonne Tab passa alla colonna dopo e Maiusc+Tab a quella prima;
  // su una voce d'elenco, e oltre l'ultima colonna, il tasto va avanti.
  { key: "Tab", run: prose(moveToColumn(1)) },
  { key: "Shift-Tab", run: prose(moveToColumn(-1)) },
  { key: "Tab", run: prose(indentListItem) },
  { key: "Tab", run: prose(holdQuoteIndent) },
  { key: "Shift-Tab", run: prose(dedentListItem) },
  // Prima di `Alt-↑/↓` delle righe: sulla chiave di una proprietà si sposta
  // la voce intera, altrove passa la mano.
  { key: "Mod-;", run: addProperty },
  { key: "Alt-ArrowUp", run: moveProperty(-1) },
  { key: "Alt-ArrowDown", run: moveProperty(1) },
];

const markdownKeymapSuffix: KeyBinding[] = [
  { key: "Mod-Shift-8", run: prose(toggleBulletList) },
  { key: "Mod-Shift-7", run: prose(toggleOrderedList) },
  { key: "Mod-Alt-ArrowUp", run: moveTableRow(-1) },
  { key: "Mod-Alt-ArrowDown", run: moveTableRow(1) },
  { key: "Mod-Alt-Shift-ArrowUp", run: insertTableRow("before") },
  { key: "Mod-Alt-Shift-ArrowDown", run: insertTableRow("after") },
  { key: "Mod-Alt-Backspace", run: deleteTableRow },
  { key: "Mod-Alt-ArrowLeft", run: moveTableColumn(-1) },
  { key: "Mod-Alt-ArrowRight", run: moveTableColumn(1) },
  { key: "Mod-Alt-Shift-ArrowLeft", run: insertTableColumn("before") },
  { key: "Mod-Alt-Shift-ArrowRight", run: insertTableColumn("after") },
  { key: "Mod-Alt-Shift-Backspace", run: deleteTableColumn },
  { key: "Mod-Alt-s", run: sortTableRows() },
  { key: "Mod-Alt-Shift-s", run: sortTableRows(-1) },
  { key: "Mod-Alt-c", run: sortTableColumns() },
  { key: "Mod-Alt-Shift-c", run: sortTableColumns(-1) },
  { key: EDIT_FORMULA_CHORD, run: editFormulaCommand },
];

export const markdownKeymap: KeyBinding[] = [...markdownKeymapPrefix, ...markdownKeymapSuffix];

/// Gli accordi del testo che la testata del frontmatter non subisce. Stanno
/// prima di `textKeymap`, che li darebbe anche sulle sue righe.
const headerKeymap: KeyBinding[] = [
  { key: "Mod-d", run: keepingHeader(duplicating(copyWithoutIds), copiesHeader) },
  { key: "Alt-ArrowUp", run: keepingHeader(textCommand("Alt-ArrowUp"), (state) => movesHeader(state, -1)) },
  { key: "Alt-ArrowDown", run: keepingHeader(textCommand("Alt-ArrowDown"), (state) => movesHeader(state, 1)) },
];

/// Il keymap completo conservato dall'adapter storico: i comandi condivisi
/// restano nella posizione precedente fra i gesti Markdown.
export const obsidianKeymap: KeyBinding[] = [
  ...markdownKeymapPrefix,
  ...headerKeymap,
  ...textKeymap,
  ...markdownKeymapSuffix,
];

/// Le scorciatoie di Fub con Maiusc e una cifra, dal tasto fisico e prima di
/// quelle di CodeMirror, che cerca per primo il segno: sulla tastiera italiana
/// Ctrl+Maiusc+7 scrive «/», e il suo `Mod-/` commenterebbe la riga. Il pannello
/// del «/», che dichiara `Mod-/`, sta a una precedenza più alta e resta com'è.
const placedDigitKeys: KeyBinding = {
  any: (view, event) => {
    const platform = keyboardPlatform(globalThis.navigator?.platform ?? "");
    return markdownKeymap.some((binding) =>
      matchesPlacedDigit(event, binding.key ?? null, platform) && (binding.run?.(view) ?? false));
  },
};

/// Le estensioni del profilo Markdown, pronte per l'adapter compatibile.
export function markdownEditingExtensions(): Extension {
  return [Prec.high(keymap.of([placedDigitKeys, ...obsidianKeymap])), autoPair, renumberLists];
}
