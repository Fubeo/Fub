// I tasti di Scrittura, coi blocchi accesi e spenti (`editor.blocks`, E2).
//
// Accesi: Mod-Shift-↑/↓ spostano il blocco (H5), Backspace all'inizio di un
// testo lo unisce al blocco sopra (H8), Invio in un paragrafo ne apre uno
// nuovo (Maiusc+Invio va a capo dentro), Mod-a prende il testo del blocco e poi
// tutti i blocchi, Mod-d duplica il blocco, e dentro un blocco di codice Tab
// rientra il codice (C4).
// Spenti, come un editor di testo: Mod-a il corpo della nota (titolo e
// proprietà no, non sono il corpo del file), Mod-d la prossima occorrenza,
// Mod-Shift-↑/↓ le righe scelte; Esc non è di Scrittura.
// Nessuno vale durante una composizione, né con Vim fuori dal modo
// inserimento (H15).
import { indentUnit, syntaxTree } from "@codemirror/language";
import { indentLess, indentMore } from "@codemirror/commands";
import { selectNextOccurrence } from "@codemirror/search";
import { EditorSelection, type EditorState, type Extension, type Line, Prec } from "@codemirror/state";
import { EditorView, keymap, type KeyBinding } from "@codemirror/view";
import { ID_AT_END } from "../../../../core/section-anchor";
import { moveLinesDown, moveLinesUp } from "../../../commands";
import { liveReveal } from "../../../live-reveal";
import { atTextStart } from "../block-prefix";
import { calloutHead } from "../callout-head";
import { keepingHeader, movesHeader } from "../commands";
import { frontmatterRange } from "../render";
import { fixedLine } from "../text-parts";
import { headerHiddenUntil, isHiddenHeaderBlock } from "./header-guard";
import { type Block, type BlockKind, bodyEnd, innermostAt, subtreeEnd } from "./model";
import { cursorRun, moveRun, siblingsOf } from "./move";
import { blockSelection, copyRun, duplicateRun, runOfSelection, selectBlocks, setBlockSelection, vimNormal } from "./selection";
import { modelNear, modelOf, unwrap } from "./transform";

type Command = (view: EditorView) => boolean;

/// Un comando che si fa da parte durante una composizione e con Vim normale.
function guarded(run: Command): Command {
  return (view) => (view.composing || vimNormal(view) ? false : run(view));
}

function moveBy(dir: -1 | 1): Command {
  return (view) => {
    const state = view.state;
    if (state.readOnly) return false;
    const blocks = modelOf(state);
    const selected = state.field(blockSelection, false);
    const run = selected ? runOfSelection(blocks, selected) : cursorRun(state, blocks);
    if (!run) return false;
    const spec = moveRun(state, blocks, run, dir);
    if (!spec) return true;
    const { follow, origin, moved, ...move } = spec;
    // La selezione di blocchi si porta dietro i suoi capi.
    const effects = selected
      ? setBlockSelection.of({ anchor: follow(selected.anchor) ?? selected.anchor, head: follow(selected.head) ?? selected.head, depth: selected.depth })
      : [];
    view.dispatch({ ...move, effects });
    return true;
  };
}

const TEXTUAL: ReadonlySet<BlockKind> = new Set(["paragraph", "heading", "bullet", "ordered", "task", "quote", "callout"]);

/// Backspace all'inizio di un paragrafo di primo livello: le righe vuote
/// sopra vanno via e il testo si attacca in fondo al blocco di testo sopra,
/// come in Notion. Sotto un blocco che non è testo, o che non finisce con del
/// testo (il recinto dentro una voce, la riga `===` di un titolo), resta il
/// Backspace di sempre. I `##` che chiudono un titolo restano in fondo, e così
/// l'indirizzo del blocco sopra: in mezzo al testo i suoi link si romperebbero.
/// Con due indirizzi uno andrebbe perso, e le righe non si uniscono.
export function mergeUpChange(state: EditorState, blocks: readonly Block[]): readonly [{ from: number; to: number }, ...{ from: number; insert: string }[]] | null {
  const { main } = state.selection;
  if (!main.empty || state.selection.ranges.length > 1) return null;
  const index = blocks.findIndex((block) => block.depth === 0 && atTextStart(state, block.from));
  if (index < 0 || blocks[index]!.kind !== "paragraph") return null;
  const sibs = siblingsOf(blocks, index);
  const at = sibs.indexOf(index);
  if (at <= 0) return null;
  const above = blocks[sibs[at - 1]!]!;
  if (!TEXTUAL.has(above.kind)) return null;
  // Fra i due c'è del testo che non è di un blocco: non se ne va con le righe vuote.
  if (state.doc.sliceString(above.to, blocks[index]!.from).trim() !== "") return null;
  // Il blocco sopra finisce nel suo ultimo discendente: il testo va lì.
  const start = blocks[index]!.from;
  const end = bodyEnd(state, above);
  const last = state.doc.lineAt(end);
  if (fixedLine(state.doc, last, syntaxTree(state))) return null;
  // L'indirizzo che non si vede lo tiene al suo posto `block-id-keep.ts`.
  const address = state.facet(liveReveal) === "mai" ? null : ID_AT_END.exec(last.text);
  if (state.facet(liveReveal) !== "mai" && (address || end < above.to)) {
    const below = blocks[index]!;
    const stop = bodyEnd(state, below);
    if (stop < below.to || ID_AT_END.test(state.doc.lineAt(stop).text)) return null;
    const cut = address ? last.from + address.index : end;
    // In un titolo l'indirizzo sta sulla sua riga, altrove in fondo al testo.
    const to = above.kind === "heading" ? state.doc.lineAt(start).to : stop;
    return [{ from: cut, to: start }, { from: to, insert: state.doc.sliceString(cut, above.to) }];
  }
  const closing = above.kind === "heading" ? closingSigns(state, last) : last.to;
  if (closing === last.to) return [{ from: above.to, to: start }];
  return [{ from: closing, to: start }, { from: state.doc.lineAt(start).to, insert: state.doc.sliceString(closing, above.to) }];
}

/// Backspace all'inizio di un testo attaccato sotto un recinto, una tabella, un
/// separatore, la riga `===` di un titolo o le proprietà: la riga sopra, col
/// testo in coda, non sarebbe più la stessa. Il testo resta dov'è e il cursore
/// va in fondo a quello del blocco sopra. `null` se le righe si uniscono.
function besideClosing(state: EditorState): number | null {
  const { main } = state.selection;
  if (!main.empty || state.selection.ranges.length > 1) return null;
  const line = state.doc.lineAt(main.head);
  if (main.head !== line.from || line.number === 1 || !line.text.trim()) return null;
  const tree = syntaxTree(state);
  const above = state.doc.line(line.number - 1);
  const yaml = frontmatterRange(state.doc);
  if (yaml && main.head >= yaml.to && above.from < yaml.to) return main.head;
  if (yaml && main.head < yaml.to) return null;
  const closed = fixedLine(state.doc, above, tree);
  // Dentro lo stesso blocco (due righe di codice) sono righe come le altre.
  if (!closed || closed.last.to >= line.to) return null;
  const node = tree.resolveInner(above.to, -1);
  if (node.name === "HeaderMark") return state.doc.line(above.number - 1).to;
  for (let each: typeof node | null = node; each; each = each.parent) {
    if (each.name === "FencedCode") return each.getChild("CodeText")?.to ?? above.to;
  }
  return above.to;
}

/// Dove cominciano i `##` che chiudono il titolo della riga, con lo spazio
/// prima: la fine della riga se non ne ha.
function closingSigns(state: EditorState, line: Line): number {
  const mark = syntaxTree(state).resolveInner(line.from + line.text.trimEnd().length, -1);
  if (mark.name !== "HeaderMark" || state.doc.sliceString(line.from, mark.from).trim() === "") return line.to;
  return line.from + line.text.slice(0, mark.from - line.from).trimEnd().length;
}

const mergeUp: Command = (view) => {
  if (view.state.readOnly) return false;
  const blocks = modelNear(view.state, view.state.selection.main.head);
  const empty = emptyParagraphChange(view.state, blocks);
  const changes = mergeUpChange(view.state, blocks) ?? (empty && [empty]);
  if (!changes) {
    const beside = besideClosing(view.state);
    if (beside === null) return false;
    view.dispatch({ selection: EditorSelection.cursor(beside), scrollIntoView: true });
    return true;
  }
  view.dispatch({ changes, selection: EditorSelection.cursor(changes[0]!.from), userEvent: "delete.backward", scrollIntoView: true });
  return true;
};

/// Una riga che chiede un a capo vero: la riga di una tabella che si sta
/// scrivendo (un `|` davanti: la riga dei trattini viene dopo, senza righe
/// vuote) o un a capo forzato di Markdown in fondo (`\` o due spazi).
const TABLE_ROW = /^\s*\|/;
const HARD_BREAK = /(?:\\| {2,})$/;

/// Invio coi blocchi, come in Notion e nel prototipo: dentro un paragrafo
/// apre un paragrafo nuovo (una riga vuota in mezzo, cioè un blocco suo), e il
/// testo dopo il cursore ci va dentro. Senza, le righe scritte con Invio
/// sarebbero un paragrafo solo di Markdown, e Esc e Backspace le
/// prenderebbero tutte insieme, la nota intera se è tutta lì (IMP-6106).
/// L'a capo dentro il paragrafo resta Maiusc+Invio. Altrove (titoli, elenchi,
/// citazioni, codice, una riga vuota) Invio è quello di sempre.
function paragraphBreakChange(state: EditorState, blocks: readonly Block[]): { from: number; to: number; insert: string } | null {
  const { main } = state.selection;
  if (!main.empty || state.selection.ranges.length > 1) return null;
  const index = innermostAt(blocks, main.head);
  if (index < 0 || blocks[index]!.kind !== "paragraph") return null;
  const block = blocks[index]!;
  if (TABLE_ROW.test(state.doc.lineAt(block.from).text)) return null;
  const line = state.doc.lineAt(main.head);
  if (main.head === line.to && HARD_BREAK.test(line.text)) return null;
  return { from: main.head, to: main.head, insert: "\n\n" };
}

const paragraphBreak: Command = (view) => {
  if (view.state.readOnly) return false;
  const change = paragraphBreakChange(view.state, modelNear(view.state, view.state.selection.main.head));
  if (!change) return false;
  view.dispatch({
    changes: change,
    selection: EditorSelection.cursor(change.from + change.insert.length),
    userEvent: "input",
    scrollIntoView: true,
  });
  return true;
};

/// Backspace sulla riga vuota che Invio ha appena aperto sotto un paragrafo:
/// torna in fondo al paragrafo in un colpo, come in Notion, invece di
/// mangiare una riga vuota alla volta.
function emptyParagraphChange(state: EditorState, blocks: readonly Block[]): { from: number; to: number } | null {
  const { main } = state.selection;
  if (!main.empty || state.selection.ranges.length > 1) return null;
  const line = state.doc.lineAt(main.head);
  if (line.text !== "" || line.number < 3) return null;
  const gap = state.doc.line(line.number - 1);
  const text = state.doc.line(line.number - 2);
  if (gap.text.trim() !== "" || text.text.trim() === "") return null;
  const index = innermostAt(blocks, text.to);
  if (index < 0 || blocks[index]!.kind !== "paragraph" || blocks[index]!.to !== text.to) return null;
  return { from: text.to, to: main.head };
}

/// Il testo del blocco di codice recintato che contiene `pos`.
export function codeTextAt(state: EditorState, pos: number): { from: number; to: number } | null {
  for (let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name !== "FencedCode") continue;
    const text = node.getChild("CodeText");
    if (!text) return null;
    return pos >= text.from && pos <= text.to ? { from: text.from, to: text.to } : null;
  }
  return null;
}

function inCode(view: EditorView): boolean {
  const { ranges } = view.state.selection;
  return ranges.every((range) => codeTextAt(view.state, range.from) !== null && codeTextAt(view.state, range.to) !== null);
}

/// Tab nel codice (anche nel sorgente di un diagramma): un rientro al
/// cursore, o alle righe di una selezione. Il rientro è quello scelto nelle
/// impostazioni (`indentUnit`, di serie due spazi come nel prototipo), non
/// il carattere Tab di `insertTab`.
const codeTab: Command = (view) => {
  if (view.state.readOnly || !inCode(view)) return false;
  if (view.state.selection.ranges.some((range) => !range.empty)) return indentMore(view);
  view.dispatch(view.state.update(view.state.replaceSelection(view.state.facet(indentUnit)), { scrollIntoView: true, userEvent: "input" }));
  return true;
};
const codeUntab: Command = (view) => (!view.state.readOnly && inCode(view) ? indentLess(view) : false);

/// La fine dell'ultima riga non vuota fra `from` e `to`, mai prima di `from`.
function trimEnd(state: EditorState, from: number, to: number): number {
  let line = state.doc.lineAt(Math.max(from, to));
  while (line.from > from && line.text.trim() === "") line = state.doc.line(line.number - 1);
  return Math.max(from, Math.min(to, line.to));
}

const ATX_HEAD = /^\s*#{1,6}(?:[ \t]+|$)/;
const ATX_CLOSE = /[ \t]+#+[ \t]*$/;
const QUOTE_HEAD = /^\s*(?:>[ \t]?)+/;

/// Il testo del blocco `index`: ciò che si scrive, senza i segni davanti
/// (`## `, `- [ ] `, `> `) né i figli. Per il codice il codice, per un
/// riquadro il titolo e il corpo; per i blocchi senza un testo proprio (una
/// tabella, una linea, l'HTML, un ripiegabile) il blocco intero.
export function blockTextSpan(state: EditorState, blocks: readonly Block[], index: number): { from: number; to: number } {
  const block = blocks[index]!;
  const first = state.doc.lineAt(block.from);
  const to = bodyEnd(state, block);
  if (block.kind === "code") {
    const code = codeTextAt(state, Math.min(block.to, first.to + 1));
    if (code) return code;
    // Un recinto ancora vuoto non ha testo; il codice rientrato è tutto testo.
    return /^\s*(?:`{3,}|~{3,})/.test(first.text) ? { from: first.to, to: first.to } : { from: block.from, to };
  }
  const parts = block.kind === "details" ? null : unwrap(state, blocks, index);
  if (!parts) return { from: block.from, to: block.to };
  // Le righe proprie finiscono dove comincia il primo figlio.
  const end = subtreeEnd(blocks, index);
  const ownTo = trimEnd(state, block.from, end > index + 1 ? blocks[index + 1]!.from - 1 : to);
  switch (block.kind) {
    case "heading": {
      const atx = ATX_HEAD.exec(first.text);
      if (atx) {
        const from = first.from + atx[0].length;
        return { from, to: Math.max(from, first.from + first.text.replace(ATX_CLOSE, "").length) };
      }
      // Setext: tutte le righe tranne la sottolineatura.
      const last = state.doc.lineAt(ownTo);
      return { from: first.from + parts.column, to: last.number > first.number ? state.doc.line(last.number - 1).to : ownTo };
    }
    case "callout": {
      const head = calloutHead(first.text);
      if (head && head.title.to > head.title.from) return { from: first.from + head.title.from, to: ownTo };
      if (ownTo <= first.to) return { from: ownTo, to: ownTo };
      const second = state.doc.line(first.number + 1);
      return { from: second.from + (QUOTE_HEAD.exec(second.text)?.[0].length ?? 0), to: ownTo };
    }
    default:
      return { from: Math.min(ownTo, first.from + parts.column), to: ownTo };
  }
}

/// I blocchi di primo livello del corpo: tutti, tranne il frontmatter e il
/// titolo ripiegato, che sono la testata della pagina e non blocchi da scegliere.
function bodyRun(state: EditorState, blocks: readonly Block[]): { first: number; last: number } | null {
  let first = -1;
  let last = -1;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    if (block.depth !== 0 || block.kind === "frontmatter" || isHiddenHeaderBlock(state, block)) continue;
    if (first < 0) first = i;
    last = i;
  }
  return first < 0 ? null : { first, last };
}

/// Mod-a coi blocchi: la prima volta il testo del blocco del cursore, la
/// seconda tutti i blocchi del corpo, come selezione di blocchi. Oltre non
/// fa altro. Una nota con la sola testata non ha blocchi da prendere: il
/// tasto si ferma lì e la selezione resta com'era.
export const selectBlockThenAll: Command = (view) => {
  const state = view.state;
  const blocks = modelOf(state);
  const { main } = state.selection;
  const selected = state.field(blockSelection, false) ?? null;
  const index = selected ? -1 : cursorRun(state, blocks)?.first ?? -1;
  if (index >= 0 && blocks[index]!.kind !== "frontmatter" && state.selection.ranges.length === 1) {
    const span = blockTextSpan(state, blocks, index);
    if (span.to > span.from && !(main.from <= span.from && main.to >= span.to)) {
      view.dispatch({ selection: EditorSelection.single(span.from, span.to), userEvent: "select" });
      return true;
    }
  }
  const body = bodyRun(state, blocks);
  if (!body) return true;
  const current = selected ? runOfSelection(blocks, selected) : null;
  if (current && current.first === body.first && current.last === body.last) return true;
  view.dispatch(selectBlocks(state, blocks, body.first, body.last));
  return true;
};

/// Mod-d coi blocchi: duplica la selezione di blocchi, o il blocco del
/// cursore. Dal cursore si continua a scrivere nella copia, allo stesso punto
/// del testo; il frontmatter non si duplica (farebbe una seconda testata) e
/// lascia il tasto alla copia della riga.
const duplicateBlock: Command = (view) => {
  const state = view.state;
  if (state.readOnly) return false;
  const blocks = modelOf(state);
  const value = state.field(blockSelection, false);
  if (value) {
    const selected = runOfSelection(blocks, value);
    if (!selected) return false;
    view.dispatch(duplicateRun(state, blocks, selected));
    return true;
  }
  const run = cursorRun(state, blocks);
  if (!run || blocks[run.first]!.kind === "frontmatter") return false;
  const spec = duplicateRun(state, blocks, run);
  const copy = (spec.selection as EditorSelection).main.from;
  const { place } = copyRun(state, blocks, run);
  const { anchor, head } = state.selection.main;
  view.dispatch({ ...spec, selection: EditorSelection.single(copy + place(anchor), copy + place(head)), effects: [] });
  return true;
};

export const blockKeys: readonly KeyBinding[] = [
  { key: "Backspace", run: guarded(mergeUp) },
  { key: "Enter", run: guarded(paragraphBreak) },
  { key: "Tab", run: guarded(codeTab) },
  { key: "Shift-Tab", run: guarded(codeUntab) },
];

/// Gli accordi che il testo ha già (Mod-a sceglie tutto, Mod-d copia la riga):
/// stanno sopra la mappa del profilo, che a pari precedenza viene prima e li
/// prenderebbe lei.
export const blockChords: readonly KeyBinding[] = [
  { key: "Mod-Shift-ArrowUp", run: guarded(moveBy(-1)) },
  { key: "Mod-Shift-ArrowDown", run: guarded(moveBy(1)) },
  { key: "Mod-a", run: guarded(selectBlockThenAll) },
  { key: "Mod-d", run: guarded(duplicateBlock) },
];

/// Dopo i segni nascosti che aprono il testo Backspace unisce i due paragrafi
/// prima che la Live, che di quei segni sa e dei blocchi no, unisca due righe.
/// Non sotto la testata, che ha il suo (`page.ts`).
const mergeSigned: Command = (view) => {
  const { state } = view;
  const { from } = state.doc.lineAt(state.selection.main.head);
  return from < state.selection.main.head && from > state.facet(headerHiddenUntil) + 1 && atTextStart(state, from) && mergeUp(view);
};
const joinKeys: readonly KeyBinding[] = [{ key: "Backspace", run: guarded(mergeSigned) }];

export const blockKeysExtension: Extension = [Prec.high(keymap.of(blockKeys)), Prec.highest(keymap.of([...blockChords, ...joinKeys]))];

/// Il corpo della nota: dal primo blocco dopo il frontmatter alla fine, o
/// tutto se il frontmatter non c'è. `null` se non c'è niente oltre il
/// frontmatter.
export function bodySpan(state: EditorState): { from: number; to: number } | null {
  const doc = state.doc;
  const range = frontmatterRange(doc);
  if (!range) return doc.length > 0 ? { from: 0, to: doc.length } : null;
  let line = doc.lineAt(Math.max(0, range.to - 1));
  while (line.number < doc.lines) {
    line = doc.line(line.number + 1);
    if (line.text.trim() !== "") return { from: line.from, to: doc.length };
  }
  return null;
}

/// Mod-a coi blocchi spenti: il corpo della nota. Il secondo non fa altro; una
/// nota col solo frontmatter non prende niente.
export const selectBody: Command = (view) => {
  const body = bodySpan(view.state);
  if (!body) return true;
  const { main, ranges } = view.state.selection;
  if (ranges.length === 1 && main.from === body.from && main.to === body.to) return true;
  view.dispatch({ selection: EditorSelection.single(body.from, body.to), userEvent: "select" });
  return true;
};

/// Mod-Shift-↑/↓ coi blocchi spenti: le righe scelte, come Alt-↑/↓, con la
/// stessa guardia della testata: una mossa che porterebbe una riga dentro o
/// fuori dal frontmatter, o ne sposterebbe un `---`, non fa niente, e il tasto
/// si ferma lì.
function moveLines(dir: -1 | 1): Command {
  return keepingHeader(dir === -1 ? moveLinesUp : moveLinesDown, (state) => movesHeader(state, dir));
}

export const plainKeys: readonly KeyBinding[] = [
  { key: "Mod-Shift-ArrowUp", run: guarded(moveLines(-1)) },
  { key: "Mod-Shift-ArrowDown", run: guarded(moveLines(1)) },
  { key: "Mod-a", run: guarded(selectBody) },
  { key: "Mod-d", run: guarded(selectNextOccurrence) },
];

export const plainKeysExtension: Extension = Prec.highest(keymap.of(plainKeys));
