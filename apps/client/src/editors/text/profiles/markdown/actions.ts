// Le azioni dell'editor del profilo Markdown: il catalogo che la barra di
// formattazione e l'intento `fub.editor.action` raggiungono per id.
//
// Ogni voce dice tre cose: come si esegue (uno `StateCommand`, lo stesso che
// la tastiera usa quando ha un accordo), dove è già applicata (lo stato
// «premuto») e se adesso ha dove agire. Gli id sono il vocabolario del
// contratto (`docs/reference/ipc-contract.md`): cambiarne uno spegne il
// pulsante di chi lo nomina.
//
// La sintassi riconosciuta è quella che la shell riconosce altrove: l'albero
// Lezer per enfasi, codice, titoli, citazioni, link e tabelle; `listItem` per
// le voci di lista; le regole dichiarate per `==` e `%%`; `containerMath` per
// le formule in riga.
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type Line,
  type StateCommand,
  type Transaction,
} from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { listItem } from "../../../../rules/syntax";
import { t } from "../../../../i18n/strings";
import { withLineBreaks } from "../../line-breaks";
import { isStrictlyInsideCode } from "./parser";
import {
  besideWikilink,
  COMMENT_PAIR,
  enclosingAt,
  HIGHLIGHT_PAIR,
  mainElements,
  type CursorElement,
} from "./cursor-elements";
import { pairElementsAt } from "./empty-pair";
import { frontmatterRange } from "./frontmatter-range";
import { addProperty, canMoveProperty, moveProperty } from "./properties";
import { colorApplies, colorPieces, colorsAt, CONTENT_COLORS, setContentColor } from "./color";
import {
  dedentListItem,
  deleteTableColumn,
  deleteTableRow,
  indentListItem,
  insertTableColumn,
  insertTableRow,
  moveTableColumn,
  moveTableRow,
  prose,
  selectedLines,
  sortTableRows,
  toggleBold,
  toggleBulletList,
  toggleComment,
  toggleHighlight,
  toggleInlineCode,
  toggleInlineMath,
  toggleItalic,
  toggleOrderedList,
  toggleStrikethrough,
  toggleSubscript,
  toggleSuperscript,
  toggleUnderline,
  toggleEmbed,
  touchesHeader,
  toggleWikilink,
} from "./commands";
import { besideAddress, isAddressLine } from "./block-id";
import { perBlock } from "./per-block";
import { decodeDestination, escapeLinkLabel, linkDestination, normalizeLabel } from "./link-syntax";
import { TABLE_CHORDS } from "./table-chords";
import { escapePipes } from "./table-model";
import { CALLOUT_TYPES } from "./kinds";
import { EDIT_FORMULA_ACTION, EDIT_FORMULA_CHORD, editFormulaCommand, formulaAtCursor } from "./math-open";
import { changePageClasses, writablePageClasses } from "./page/classes";
import { PAGE_FONTS, PAGE_WIDE_ACTION, pageFontAction } from "./page/page-action-ids";

export interface MarkdownAction {
  readonly run: StateCommand;
  /// Già applicata dove sta il cursore principale; assente per chi inserisce.
  readonly active?: (state: EditorState) => boolean;
  /// Ha dove agire. Assente = ovunque si scriva.
  readonly applicable?: (state: EditorState) => boolean;
  /// Dentro il codice il testo è letterale: l'azione non ha senso lì, e la
  /// barra la spegne invece di scrivere marcatori che diventano codice.
  readonly prose?: boolean;
  /// L'accordo della keymap del profilo, per il suggerimento del pulsante.
  readonly chord?: string;
  /// L'azione con gli argomenti di un comando rapido («/tab 3x4»): `null`
  /// se non sono buoni; senza argomenti è `run`. Assente per chi non ne
  /// prende.
  readonly withParams?: (params: Readonly<Record<string, unknown>>) => StateCommand | null;
}

// ── Letture ──────────────────────────────────────────────────────────────────

/// Il nodo più interno di uno dei tipi dati che contiene la selezione
/// principale. A cursore vuoto conta l'interno stretto: subito fuori da
/// `**x**` il grassetto non è premuto.
function enclosing(state: EditorState, names: ReadonlySet<string>): SyntaxNode | null {
  return enclosingAt(state, state.selection.main, names);
}

const nodeSet = (...names: string[]): ReadonlySet<string> => new Set(names);
const LINK = nodeSet("Link");
const FENCED = nodeSet("FencedCode");
const TABLE = nodeSet("Table");

/// Lo stato premuto di un elemento in riga, dal cursore principale.
const pressed = (element: CursorElement) => (state: EditorState): boolean =>
  mainElements(state).has(element) || pairElementsAt(state).has(element);

/// Dove comincia il contenuto di una riga: dopo citazione, pallino e casella.
function contentStart(text: string): number {
  return listItem(text)?.markerEnd ?? 0;
}

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;

function headingLevel(text: string): number {
  return ATX.exec(text.slice(contentStart(text)))?.[1].length ?? 0;
}

/// Il titolo Setext (`Titolo` sopra `===` o `---`) di cui `line` fa parte,
/// sottolineatura compresa: le righe del testo, la sottolineatura e il livello.
interface Setext {
  readonly first: Line;
  readonly underline: Line;
  readonly level: number;
}

function setextAt(state: EditorState, line: Line): Setext | null {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.from + contentStart(line.text), 1); node; node = node.parent) {
    if (node.name !== "SetextHeading1" && node.name !== "SetextHeading2") continue;
    const first = state.doc.lineAt(node.from);
    const underline = state.doc.lineAt(node.to);
    if (underline.number === first.number) return null;
    return { first, underline, level: node.name === "SetextHeading1" ? 1 : 2 };
  }
  return null;
}

/// Il livello del titolo della riga, ATX o Setext; `0` se non lo è.
export function lineHeading(state: EditorState, line: Line): number {
  return setextAt(state, line)?.level ?? headingLevel(line.text);
}

/// Riscrive un titolo Setext al livello dato: un titolo ATX su una riga sola
/// (le righe del testo si uniscono con uno spazio), o il paragrafo senza la
/// sottolineatura. Il prefisso di citazione o di voce della prima riga resta.
function rewriteSetext(state: EditorState, setext: Setext, level: number): ChangeSpec[] {
  const doc = state.doc;
  const last = doc.line(setext.underline.number - 1);
  const specs: ChangeSpec[] = [{ from: last.to, to: setext.underline.to }];
  if (level === 0) return specs;
  // Modifiche piccole invece di una riscrittura: il cursore resta nel testo.
  const indent = (line: Line) => {
    const start = contentStart(line.text);
    return start + /^[ \t]*/.exec(line.text.slice(start))![0].length;
  };
  specs.push({ from: setext.first.from + contentStart(setext.first.text), to: setext.first.from + indent(setext.first), insert: `${"#".repeat(level)} ` });
  for (let n = setext.first.number + 1; n < setext.underline.number; n++) {
    const line = doc.line(n);
    specs.push({ from: doc.line(n - 1).to, to: line.from + indent(line), insert: " " });
  }
  return specs;
}

/// Le righe su cui agisce un'azione di riga: quelle della selezione, senza le
/// vuote quando sono più d'una (un titolo su una riga vuota è un titolo da
/// scrivere; dieci righe vuote in una selezione no) e senza il codice.
function proseLines(state: EditorState): Line[] {
  const lines = selectedLines(state);
  const chosen = lines.length > 1 ? lines.filter((line) => line.text.trim() !== "" && !isAddressLine(line.text)) : lines;
  return chosen.filter((line) => !isStrictlyInsideCode(state, line.from));
}

/// Applica le modifiche come una battuta, con i cursori che finiscono **dopo**
/// ciò che è stato inserito dove stavano: su una riga vuota, `## ` lascia il
/// cursore pronto a scrivere il titolo.
function dispatchChanges(
  state: EditorState,
  dispatch: Parameters<StateCommand>[0]["dispatch"],
  specs: readonly ChangeSpec[],
): boolean {
  if (specs.length === 0) return false;
  const changes = state.changes(specs);
  if (changes.empty) return false;
  dispatch(state.update({
    changes,
    selection: state.selection.map(changes, 1),
    scrollIntoView: true,
    userEvent: "input",
  }));
  return true;
}

/// Un comando si può eseguire qui? Lo si chiede al comando stesso, con un
/// `dispatch` che non scrive: i comandi del profilo restituiscono `false`
/// dove non hanno niente da fare.
function wouldRun(command: StateCommand): (state: EditorState) => boolean {
  return (state) => command({ state, dispatch: () => {} });
}

// ── Titoli e paragrafo ───────────────────────────────────────────────────────

/// Fa delle righe un titolo del livello dato, `0` = paragrafo. Se sono già
/// tutte di quel livello tornano paragrafo: il pulsante premuto si spegne.
function setHeading(level: number): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const lines = proseLines(state);
    if (lines.length === 0) return false;
    const next = level > 0 && lines.every((line) => lineHeading(state, line) === level) ? 0 : level;
    const specs: ChangeSpec[] = [];
    const rewritten = new Set<number>();
    for (const line of lines) {
      const setext = setextAt(state, line);
      if (setext) {
        if (rewritten.has(setext.first.number)) continue;
        rewritten.add(setext.first.number);
        if (setext.level !== next) specs.push(...rewriteSetext(state, setext, next));
        continue;
      }
      const start = contentStart(line.text);
      const match = ATX.exec(line.text.slice(start));
      const from = line.from + start;
      const to = from + (match ? match[0].length : /^ {0,3}/.exec(line.text.slice(start))![0].length);
      const insert = next > 0 ? `${"#".repeat(next)} ` : "";
      if (state.doc.sliceString(from, to) !== insert) specs.push({ from, to, insert });
    }
    return dispatchChanges(state, dispatch, specs) || specs.length === 0;
  };
}

function headingActive(level: number): (state: EditorState) => boolean {
  return (state) => {
    const line = state.doc.lineAt(state.selection.main.head);
    if (isStrictlyInsideCode(state, line.from)) return false;
    return lineHeading(state, line) === level;
  };
}

// ── Citazione e callout ──────────────────────────────────────────────────────

const QUOTED = /^( {0,3})> ?/;

/// Citazione come interruttore: se tutte le righe lo sono già perdono un
/// livello, altrimenti diventano citazione quelle che non lo sono. Le righe
/// vuote in mezzo restano dentro (`>`), o la citazione si spezzerebbe.
const toggleQuote: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const lines = selectedLines(state).filter((line) => !isStrictlyInsideCode(state, line.from));
  if (lines.length === 0) return false;
  const quoted = lines.filter((line) => line.text.trim() !== "");
  const all = (quoted.length ? quoted : lines).every((line) => QUOTED.test(line.text));
  const specs: ChangeSpec[] = [];
  for (const line of lines) {
    const match = QUOTED.exec(line.text);
    if (all) {
      if (match) specs.push({ from: line.from, to: line.from + match[0].length, insert: match[1] });
    } else if (!match) {
      specs.push({ from: line.from, insert: line.text.trim() === "" && lines.length > 1 ? ">" : "> " });
    }
  }
  return dispatchChanges(state, dispatch, specs);
};

const quoteActive = (state: EditorState): boolean => {
  const line = state.doc.lineAt(state.selection.main.head);
  return QUOTED.test(line.text) && !isStrictlyInsideCode(state, line.from);
};

/// L'intestazione di un callout, `> [!tipo]` con l'eventuale piega e titolo.
const CALLOUT_HEAD = /^( {0,3})> ?\[![^\]\s]+\][+-]?[ \t]*(.*)$/;

/// Il callout attorno al cursore: dall'intestazione all'ultima riga citata
/// che la segue. Un callout annidato dentro un altro è corpo del primo.
function enclosingCallout(state: EditorState): { first: number; last: number } | null {
  const doc = state.doc;
  let at = doc.lineAt(state.selection.main.head).number;
  if (!QUOTED.test(doc.line(at).text) || isStrictlyInsideCode(state, doc.line(at).from)) return null;
  while (!CALLOUT_HEAD.test(doc.line(at).text)) {
    if (at === 1 || !QUOTED.test(doc.line(at - 1).text)) return null;
    at -= 1;
  }
  let last = at;
  while (last < doc.lines && QUOTED.test(doc.line(last + 1).text) && !CALLOUT_HEAD.test(doc.line(last + 1).text)) last += 1;
  return { first: at, last };
}

/// Toglie il callout e lascia il testo: il titolo, se c'è, resta come riga,
/// le altre righe perdono un livello di citazione.
function removeCallout(
  state: EditorState,
  dispatch: Parameters<StateCommand>[0]["dispatch"],
  callout: { first: number; last: number },
): boolean {
  const doc = state.doc;
  const head = doc.line(callout.first);
  const match = CALLOUT_HEAD.exec(head.text)!;
  const title = match[2]!.trim();
  const specs: ChangeSpec[] = [];
  if (title !== "") specs.push({ from: head.from, to: head.to, insert: `${match[1]}${title}` });
  else if (callout.last > callout.first) specs.push({ from: head.from, to: doc.line(callout.first + 1).from });
  else specs.push({ from: head.from, to: head.to });
  for (let n = callout.first + 1; n <= callout.last; n += 1) {
    const line = doc.line(n);
    const quoted = QUOTED.exec(line.text)!;
    specs.push({ from: line.from, to: line.from + quoted[0].length, insert: quoted[1] });
  }
  return dispatchChanges(state, dispatch, specs);
}

const calloutActive = (state: EditorState): boolean => enclosingCallout(state) !== null;

/// Un callout: l'intestazione `> [!note]` sopra le righe, che diventano il suo
/// corpo. Su una riga vuota si scrive l'intestazione e si resta nel corpo.
/// Dentro un callout, lo toglie.
const insertCallout: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const callout = enclosingCallout(state);
  if (callout) return removeCallout(state, dispatch, callout);
  return wrapCallout(state, dispatch, null);
};

/// Il riquadro attorno alle righe scelte. Senza tipo è `note`, selezionato
/// perché lo si riscriva; con un tipo il cursore va alla fine del corpo.
function wrapCallout(state: EditorState, dispatch: (tr: Transaction) => void, type: string | null): boolean {
  const kind = type ?? "note";
  const lines = selectedLines(state);
  const first = lines[0]!;
  const last = lines[lines.length - 1]!;
  if (lines.length === 1 && first.text.trim() === "") {
    const insert = `> [!${kind}]\n> `;
    dispatch(state.update({
      changes: { from: first.from, to: first.to, insert: withLineBreaks(state, insert) },
      selection: EditorSelection.cursor(first.from + insert.length),
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  }
  const body = state.doc.sliceString(first.from, last.to).split("\n")
    .map((text) => (text.trim() === "" ? ">" : `> ${text}`));
  const insert = [`> [!${kind}]`, ...body].join("\n");
  dispatch(state.update({
    changes: { from: first.from, to: last.to, insert: withLineBreaks(state, insert) },
    // Il tipo, `note`, fra `> [!` e `]`: lo si riscrive per scegliere un altro.
    selection: type === null
      ? EditorSelection.range(first.from + 4, first.from + 8)
      : EditorSelection.cursor(first.from + insert.length),
    scrollIntoView: true,
    userEvent: "input",
  }));
  return true;
}

/// Le colonne (K3): `[!columns]` con un `[!column]` per ogni blocco delle
/// righe selezionate, da due a quattro; un blocco solo va nella prima e la
/// seconda resta vuota, e su una riga vuota due colonne vuote, col cursore
/// nella prima.
const insertColumns: StateCommand = (target) => columnsOf(2)(target);

/// La riga vuota `line` sta dentro un blocco che comincia dopo `from`: il
/// codice, la formula, i paragrafi di una stessa voce. Fra due voci sta fra due
/// blocchi.
function insideBlock(state: EditorState, line: Line, from: number): boolean {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.from, 1); node?.parent; node = node.parent) {
    if (node.name === "BulletList" || node.name === "OrderedList") continue;
    if (node.from >= from && node.from < line.from && node.to > line.to) return true;
  }
  return false;
}

/// Le colonne, almeno `count`: i blocchi scelti, e colonne vuote fino a
/// `count`. Ogni riga fra il primo e l'ultimo blocco resta, anche quelle fra
/// due selezioni; le righe vuote ai bordi restano fuori.
function columnsOf(count: number): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const nl = "\n";
    const chosen = selectedLines(state);
    const written = chosen.filter((line) => line.text.trim() !== "");
    const first = written[0] ?? chosen[0]!;
    const last = written[written.length - 1] ?? first;
    // I blocchi, e quante righe vuote precedono ognuno.
    const blocks: { gap: number; body: string[] }[] = [];
    let gap = 0;
    for (let n = first.number; n <= last.number; n++) {
      const line = state.doc.line(n);
      const block = blocks[blocks.length - 1];
      if (line.text.trim() === "") {
        if (block && gap === 0 && insideBlock(state, line, first.from)) block.body.push(line.text);
        else gap++;
        continue;
      }
      // Un indirizzo su una riga sua resta col blocco che chiude.
      if (block && (gap === 0 || isAddressLine(line.text))) block.body.push(...Array<string>(gap).fill(""), line.text);
      else blocks.push({ gap, body: [line.text] });
      gap = 0;
    }
    if (blocks.length > 4) return false;
    while (blocks.length < count) blocks.push({ gap: 1, body: [""] });
    const column = (body: string[]) => [`> > [!column]`, ...body.map((text) => `> > ${text}`)].join(nl);
    const text = `> [!columns]${nl}${blocks.map(({ gap: before, body }, i) => (i === 0 ? "" : `>${nl}`.repeat(before)) + column(body)).join(nl)}`;
    const cursor = first.from + `> [!columns]${nl}> > [!column]${nl}> > `.length + blocks[0]!.body[0]!.length;
    dispatch(state.update({
      changes: { from: first.from, to: last.to, insert: withLineBreaks(state, text) },
      selection: EditorSelection.cursor(cursor),
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  };
}

/// Un ripiegabile (K2, H9): `<details>` con il sommario intorno alle righe
/// selezionate, che diventano il contenuto; su una riga vuota lo scheletro,
/// col cursore nel sommario. Le righe vuote dentro tengono il contenuto
/// Markdown, che senza si leggerebbe come HTML.
const insertDetails: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const nl = "\n";
  const lines = selectedLines(state);
  const first = lines[0]!;
  const last = lines[lines.length - 1]!;
  const open = `<details>${nl}<summary>`;
  if (lines.length === 1 && first.text.trim() === "") {
    dispatch(state.update({
      changes: { from: first.from, to: first.to, insert: withLineBreaks(state, `${open}</summary>${nl}${nl}${nl}${nl}</details>`) },
      selection: EditorSelection.cursor(first.from + open.length),
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  }
  const body = state.doc.sliceString(first.from, last.to);
  dispatch(state.update({
    changes: { from: first.from, to: last.to, insert: withLineBreaks(state, `${open}</summary>${nl}${nl}${body}${nl}${nl}</details>`) },
    selection: EditorSelection.cursor(first.from + open.length),
    scrollIntoView: true,
    userEvent: "input",
  }));
  return true;
};

// ── Liste ────────────────────────────────────────────────────────────────────

/// Le righe diventano attività; se lo sono già tutte, tornano voci semplici.
/// Una voce senza casella la guadagna, una riga senza voce diventa `- [ ] `.
/// Spuntare resta di `Mod-Enter`: questo pulsante dice «è una lista di cose
/// da fare», non «è fatta».
const toggleTaskList: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const lines = proseLines(state);
  if (lines.length === 0) return false;
  const items = lines.map((line) => listItem(line.text));
  const all = items.every((item) => item !== null && item.symbol !== null);
  const specs: ChangeSpec[] = [];
  lines.forEach((line, index) => {
    const item = items[index];
    if (all) {
      specs.push({ from: line.from + item!.boxFrom, to: line.from + item!.markerEnd });
      return;
    }
    if (item && item.symbol !== null) return;
    if (item && item.kind !== "quote") {
      specs.push({ from: line.from + item.markerEnd, insert: "[ ] " });
      return;
    }
    const at = item ? item.markerEnd : /^\s*/.exec(line.text)![0].length;
    specs.push({ from: line.from + at, insert: "- [ ] " });
  });
  return dispatchChanges(state, dispatch, specs);
};

function listActive(kind: "bullet" | "ordered" | "task"): (state: EditorState) => boolean {
  return (state) => {
    const line = state.doc.lineAt(state.selection.main.head);
    if (isStrictlyInsideCode(state, line.from)) return false;
    const item = listItem(line.text);
    if (!item || item.kind === "quote") return false;
    if (kind === "task") return item.symbol !== null;
    return item.kind === kind && item.symbol === null;
  };
}

// ── Blocchi recintati ────────────────────────────────────────────────────────

/// Il recinto che contiene la selezione principale, se c'è: `from`/`to` delle
/// righe d'apertura e di chiusura.
interface Fence {
  readonly open: Line;
  readonly close: Line | null;
}

function enclosingCodeFence(state: EditorState): Fence | null {
  const node = enclosing(state, FENCED) ?? (() => {
    // Sulla riga del recinto stessa il cursore è nel nodo anche a bordo.
    const line = state.doc.lineAt(state.selection.main.head);
    const inner = syntaxTree(state).resolveInner(line.from, 1);
    for (let n: SyntaxNode | null = inner; n; n = n.parent) if (n.name === "FencedCode") return n;
    return null;
  })();
  if (!node) return null;
  const marks = node.getChildren("CodeMark");
  const open = state.doc.lineAt(node.from);
  const close = marks.length >= 2 ? state.doc.lineAt(marks[marks.length - 1]!.from) : null;
  return { open, close: close && close.number !== open.number ? close : null };
}

const MATH_FENCE = /^\s*\$\$\s*$/;

/// Il blocco di formula `$$` … `$$` che contiene il cursore. Le righe di soli
/// `$$` fuori dal codice si accoppiano in ordine dall'inizio del documento,
/// come le scrive chi le apre e le chiude: una chiusura non è mai l'apertura
/// del blocco seguente, il testo fra due blocchi non sta in nessuno dei due, e
/// le righe vuote nel corpo non lo spezzano. Un `$$` letterale in un recinto
/// di codice non conta.
function enclosingMathFence(state: EditorState): Fence | null {
  const doc = state.doc;
  const here = doc.lineAt(state.selection.main.head).number;
  let open: Line | null = null;
  let n = 0;
  for (const text of doc.iterLines()) {
    n += 1;
    if (open === null && n > here) return null;
    if (!text.includes("$$") || !MATH_FENCE.test(text)) continue;
    const line = doc.line(n);
    if (isStrictlyInsideCode(state, line.from + 1) || isStrictlyInsideCode(state, line.from)) continue;
    if (open === null) {
      open = line;
      continue;
    }
    if (open.number <= here && here <= n) return { open, close: line };
    open = null;
  }
  return null;
}

/// Avvolge le righe della selezione in un recinto, o lo toglie se il cursore
/// ci sta già dentro. Su una riga vuota apre un recinto vuoto col cursore in
/// mezzo. `apart`: un recinto che a filo di altro testo non varrebbe (`$$`)
/// nasce con le righe vuote che mancano.
function toggleFence(
  fence: (content: string) => string,
  find: (state: EditorState) => Fence | null,
  apart = false,
): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const found = find(state);
    if (found) {
      const specs: ChangeSpec[] = [];
      // Un a capo vale una posizione, qualunque sia il separatore.
      specs.push({ from: found.open.from, to: Math.min(found.open.to + 1, state.doc.length) });
      if (found.close) {
        specs.push({ from: Math.max(0, found.close.from - 1), to: found.close.to });
      }
      return dispatchChanges(state, dispatch, specs);
    }
    const lines = selectedLines(state);
    const first = lines[0]!;
    const last = lines[lines.length - 1]!;
    const content = state.doc.sliceString(first.from, last.to);
    const mark = fence(content);
    const nl = "\n";
    const text = (number: number) => number >= 1 && number <= state.doc.lines && state.doc.line(number).text.trim() !== "";
    const before = apart && text(first.number - 1) ? nl : "";
    const after = apart && text(last.number + 1) ? nl : "";
    if (lines.length === 1 && content.trim() === "") {
      dispatch(state.update({
        changes: { from: first.from, to: first.to, insert: withLineBreaks(state, `${before}${mark}${nl}${nl}${mark}${after}`) },
        selection: EditorSelection.cursor(first.from + before.length + mark.length + nl.length),
        scrollIntoView: true,
        userEvent: "input",
      }));
      return true;
    }
    const changes = state.changes([
      { from: first.from, insert: withLineBreaks(state, `${before}${mark}${nl}`) },
      { from: last.to, insert: withLineBreaks(state, `${nl}${mark}${after}`) },
    ]);
    // La selezione resta sul contenuto: dentro l'apertura, prima della chiusura.
    const map = (pos: number) => changes.mapPos(pos, pos >= last.to ? -1 : 1);
    dispatch(state.update({
      changes,
      selection: EditorSelection.create(
        state.selection.ranges.map((range) => EditorSelection.range(map(range.anchor), map(range.head))),
        state.selection.mainIndex,
      ),
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  };
}

/// Il recinto deve essere più lungo di ogni corsa di backtick a inizio riga
/// nel contenuto, altrimenti lo chiuderebbe il contenuto stesso.
export function backtickFence(content: string): string {
  let width = 3;
  for (const match of content.matchAll(/^\s*(`{3,})/gm)) width = Math.max(width, match[1]!.length + 1);
  return "`".repeat(width);
}

const toggleCodeBlock = toggleFence(backtickFence, enclosingCodeFence);

/// Il blocco di codice in `language`: su una riga vuota un recinto nuovo col
/// cursore dentro; altrimenti il blocco della barra, col linguaggio scritto
/// sulla sua apertura.
function codeBlockIn(language: string): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const here = state.doc.lineAt(state.selection.main.head);
    if (state.selection.main.empty && here.text.trim() === "" && !enclosingCodeFence(state)) {
      const nl = "\n";
      const open = "```" + language;
      dispatch(state.update({
        changes: { from: here.from, to: here.to, insert: withLineBreaks(state, `${open}${nl}${nl}` + "```") },
        selection: EditorSelection.cursor(here.from + open.length + nl.length),
        scrollIntoView: true,
        userEvent: "input",
      }));
      return true;
    }
    let made: Transaction | null = null;
    if (!toggleCodeBlock({ state, dispatch: (tr) => { made = tr; } }) || !made) return false;
    const tr = made as Transaction;
    const fence = enclosingCodeFence(tr.state);
    if (!fence) {
      dispatch(tr);
      return true;
    }
    const named = tr.state.changes({ from: fence.open.to, insert: language });
    dispatch(state.update({ changes: tr.changes.compose(named), selection: tr.newSelection.map(named, 1), scrollIntoView: true, userEvent: "input" }));
    return true;
  };
}

/// Il riquadro di tipo `type`, col cursore nel corpo.
function calloutOf(type: string): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly || enclosingCallout(state)) return false;
    return wrapCallout(state, dispatch, type);
  };
}
/// Nel codice i `$$` sono testo: il blocco di formula non li tocca.
const toggleMathBlock = prose(toggleFence(() => "$$", enclosingMathFence, true));

// ── Inserimenti ──────────────────────────────────────────────────────────────

/// Inserisce un blocco su righe sue, separato da righe vuote da ciò che gli
/// sta intorno: al posto della riga del cursore se è vuota, altrimenti dopo.
/// Senza la riga vuota sopra, `---` sotto un paragrafo lo farebbe diventare un
/// titolo Setext e una tabella gli si attaccherebbe. Dopo il blocco resta una
/// riga su cui continuare a scrivere. `select` riceve dove comincia il blocco.
function insertBlock(
  state: EditorState,
  dispatch: Parameters<StateCommand>[0]["dispatch"],
  lines: readonly string[],
  select: (start: number) => { anchor: number; head?: number },
): boolean {
  if (state.readOnly) return false;
  const here = state.doc.lineAt(state.selection.main.to);
  // Il testo si compone con "\n": `start` e ciò che ne ricava `select` sono
  // posizioni del documento.
  const nl = "\n";
  const blank = here.text.trim() === "";
  const previous = here.number > 1 ? state.doc.line(here.number - 1) : null;
  const next = here.number < state.doc.lines ? state.doc.line(here.number + 1) : null;
  const before = blank ? (previous && previous.text.trim() !== "" ? nl : "") : `${nl}${nl}`;
  // La riga che chiude il blocco: la porta il testo originale se sotto c'è già
  // una riga vuota, altrimenti la si scrive.
  const after = next === null || next.text.trim() !== "" ? nl : "";
  const from = blank ? here.from : here.to;
  const start = from + before.length;
  const { anchor, head } = select(start);
  dispatch(state.update({
    changes: { from, to: here.to, insert: withLineBreaks(state, `${before}${lines.join(nl)}${after}`) },
    selection: EditorSelection.single(anchor, head ?? anchor),
    scrollIntoView: true,
    userEvent: "input",
  }));
  return true;
}

/// Un `---` sulla prima riga apre le proprietà, e il `---` dopo le chiude: il
/// testo in mezzo diventerebbe YAML. Quando il divisore farebbe quella coppia
/// si scrive `***`, che è la stessa linea.
const insertRule: StateCommand = ({ state, dispatch }) => {
  const rule = pairsWithRule(state) ? "***" : "---";
  return insertBlock(state, dispatch, [rule], (start) => ({ anchor: start + "---\n".length }));
};

function pairsWithRule(state: EditorState): boolean {
  const { doc } = state;
  if (frontmatterRange(doc)) return false;
  const first = doc.line(1).text.replace(/^\uFEFF/, "").trim();
  if (first === "---") return true;
  if (first !== "" || doc.lineAt(state.selection.main.to).number > 1) return false;
  for (let n = 2; n <= doc.lines; n++) if (/^\s*(?:---|\.\.\.)\s*$/.test(doc.line(n).text)) return true;
  return false;
}

/// L'indice dei titoli (K4, H9): un recinto ```toc``` vuoto, che la resa
/// riempie; il cursore va sotto, dove l'indice si legge già reso.
const insertToc: StateCommand = ({ state, dispatch }) =>
  insertBlock(state, dispatch, ["```toc", "```"], (start) => ({ anchor: start + "```toc\n```\n".length }));

/// Il segnalibro web (K8, H9): un paragrafo che comincia con `https://`, col
/// cursore in fondo per scriverci o incollarci l'indirizzo.
const insertLinkCard: StateCommand = ({ state, dispatch }) =>
  insertBlock(state, dispatch, ["https://"], (start) => ({ anchor: start + "https://".length }));

/// Persona e data (K5, K6, H9): una `@` al cursore, staccata dalla parola prima,
/// che apre le proposte di `@`.
const insertMention: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const range = state.selection.main;
  const before = state.doc.sliceString(Math.max(0, range.from - 1), range.from);
  const insert = before === "" || /\s/.test(before) ? "@" : " @";
  dispatch(state.update({
    changes: { from: range.from, to: range.to, insert },
    selection: EditorSelection.cursor(range.from + insert.length),
    scrollIntoView: true,
    userEvent: "input",
  }));
  return true;
};

/// Una tabella da due colonne, con la prima intestazione selezionata per
/// scriverci sopra. Righe separate da tabulazioni (incollate da un foglio)
/// diventano invece la tabella stessa, la prima riga come intestazione.
const insertTable: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const range = state.selection.main;
  const selected = state.doc.sliceString(range.from, range.to);
  const rows = selected.split(/\r?\n/).filter((row) => row.trim() !== "");
  if (!range.empty && rows.length > 0 && rows.every((row) => row.includes("\t"))) {
    const cells = rows.map((row) => row.split("\t").map((cell) => escapePipes(cell.trim())));
    const width = Math.max(...cells.map((row) => row.length));
    const line = (row: string[]) =>
      `| ${Array.from({ length: width }, (_, i) => row[i] ?? "").join(" | ")} |`;
    const table = [line(cells[0]!), `| ${Array(width).fill("---").join(" | ")} |`, ...cells.slice(1).map(line)];
    dispatch(state.update({
      changes: { from: range.from, to: range.to, insert: withLineBreaks(state, table.join("\n")) },
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  }
  const first = t("editor.table.column", { n: 1 });
  const second = t("editor.table.column", { n: 2 });
  const lines = [`| ${first} | ${second} |`, "| --- | --- |", "|  |  |"];
  return insertBlock(state, dispatch, lines, (start) => ({ anchor: start + 2, head: start + 2 + first.length }));
};

/// Una tabella di `rows` righe per `cols` colonne, intestazione compresa, col
/// primo titolo selezionato.
function tableOf(rows: number, cols: number): StateCommand {
  return ({ state, dispatch }) => {
    const heads = Array.from({ length: cols }, (_, i) => t("editor.table.column", { n: i + 1 }));
    const empty = `| ${Array(cols).fill("").join(" | ")} |`;
    const lines = [`| ${heads.join(" | ")} |`, `| ${Array(cols).fill("---").join(" | ")} |`, ...Array<string>(rows - 1).fill(empty)];
    return insertBlock(state, dispatch, lines, (start) => ({ anchor: start + 2, head: start + 2 + heads[0]!.length }));
  };
}

/// Un intero dentro i limiti, o `null` se non è un numero.
function whole(value: unknown, low: number, high: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(high, Math.max(low, Math.round(value)));
}

/// Gli argomenti di un'azione: vuoti vuol dire l'azione della barra.
function given(params: Readonly<Record<string, unknown>>): boolean {
  return Object.keys(params).length > 0;
}

function inWikilink(state: EditorState): boolean {
  const here = mainElements(state);
  return here.has("wikilink") || here.has("embed");
}

/// Il link: la selezione ne diventa il testo, o l'indirizzo se lo è già; il
/// cursore finisce dove resta da scrivere. Dentro un link lo toglie, e resta
/// il testo. Un wikilink e un incorporamento sono già un collegamento, e non
/// di questa forma: lì non c'è niente da fare.
const toggleLink: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  if (inWikilink(state)) return false;
  const link = enclosing(state, LINK);
  if (link) {
    const marks = link.getChildren("LinkMark");
    if (marks.length < 2) return false;
    const label = state.doc.sliceString(marks[0]!.to, marks[1]!.from);
    dispatch(state.update({
      changes: { from: link.from, to: link.to, insert: withLineBreaks(state, label) },
      selection: EditorSelection.range(link.from, link.from + label.length),
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  }
  return wrapLink("")({ state, dispatch });
};

function wrapLink(prefix: string): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    let { from, to } = besideWikilink(state, state.selection.main);
    if (from === to && prefix === "") {
      const word = state.wordAt(from);
      if (word) ({ from, to } = word);
    }
    const text = state.doc.sliceString(from, to);
    const url = /^(?:[a-z][a-z0-9+.-]*:\/\/|www\.|mailto:)\S+$/i.test(text.trim());
    const insert = url ? `${prefix}[](${linkDestination(text.trim())})` : `${prefix}[${escapeLinkLabel(text)}]()`;
    const cursor = url ? from + prefix.length + 1 : from + insert.length - 1;
    dispatch(state.update({
      changes: { from, to, insert: withLineBreaks(state, insert) },
      selection: EditorSelection.cursor(text === "" ? from + prefix.length + 1 : cursor),
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  };
}

const insertImage = wrapLink("!");

/// Un diagramma: un recinto `mermaid` vuoto, col cursore dentro, dove il
/// completamento propone i modelli. Su una riga vuota prende il suo posto,
/// altrimenti va sotto.
const insertDiagram: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const line = state.doc.lineAt(state.selection.main.head);
  const nl = "\n";
  const blank = line.text.trim() === "";
  const before = blank ? "" : nl;
  const open = "```mermaid";
  const at = blank ? line.from : line.to;
  dispatch(state.update({
    changes: { from: at, to: blank ? line.to : at, insert: withLineBreaks(state, `${before}${open}${nl}${nl}\`\`\``) },
    selection: EditorSelection.cursor(at + before.length + open.length + nl.length),
    scrollIntoView: true,
    userEvent: "input",
  }));
  return true;
};

// I modelli stanno in un chunk loro, come per il completamento: il «/» li
// chiede quando si apre, e un modello chiesto prima che arrivino dà il
// recinto vuoto, dove il completamento li propone.
type DiagramTemplates = typeof import("./diagram-templates");
let diagramTemplates: DiagramTemplates | null = null;
let diagramTemplatesLoading: Promise<void> | null = null;

/// Chiede i modelli dei diagrammi, una volta sola.
export function loadDiagramTemplates(): Promise<void> {
  diagramTemplatesLoading ??= import("./diagram-templates").then(
    (module) => void (diagramTemplates = module),
    (error: unknown) => {
      diagramTemplatesLoading = null;
      console.warn("Fub: i modelli dei diagrammi non si caricano.", error);
    },
  );
  return diagramTemplatesLoading;
}

/// Un diagramma dal modello `id`: il recinto `mermaid` col corpo del modello,
/// nella lingua dell'interfaccia, e il cursore alla fine del corpo.
function diagramOf(id: string): StateCommand | null {
  if (!diagramTemplates) {
    void loadDiagramTemplates();
    return insertDiagram;
  }
  const { DIAGRAM_TEMPLATES, templateText } = diagramTemplates;
  const template = DIAGRAM_TEMPLATES.find((each) => each.id === id);
  if (!template) return null;
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const line = state.doc.lineAt(state.selection.main.head);
    const nl = "\n";
    const blank = line.text.trim() === "";
    const before = blank ? "" : nl;
    // Il recinto sta a filo del margine, come quello vuoto: anche il corpo.
    const body = templateText(template, t("slash.locale").slice(0, 2), "");
    const open = "```mermaid";
    const at = blank ? line.from : line.to;
    const insert = `${before}${open}${nl}${body}${nl}\`\`\``;
    dispatch(state.update({
      changes: { from: at, to: blank ? line.to : at, insert: withLineBreaks(state, insert) },
      selection: EditorSelection.cursor(at + insert.length - 3 - nl.length),
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  };
}

/// Un testo al cursore, staccato dalla parola prima e seguito da uno spazio:
/// il link a una nota, a una sezione, alla giornaliera di una data.
function insertInline(text: string): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const range = besideWikilink(state, state.selection.main);
    const before = state.doc.sliceString(Math.max(0, range.from - 1), range.from);
    const insert = `${before === "" || /\s/.test(before) ? "" : " "}${text} `;
    dispatch(state.update({
      changes: { from: range.from, to: range.to, insert },
      selection: EditorSelection.cursor(range.from + insert.length),
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  };
}

/// Il bersaglio di un wikilink scelto in un passo: niente `]]`, `|` o a-capo.
function linkTarget(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" && !/[\]|\r\n]/.test(value) ? value.trim() : null;
}

/// Una nota a piè di pagina: il richiamo dopo la selezione col primo numero
/// libero, la definizione in fondo al documento, e il cursore lì a scriverla.
const insertFootnote: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const text = state.doc.toString();
  const used = new Set([...text.matchAll(/\[\^([^\]\s]+)\]/g)].map((match) => match[1]));
  let n = 1;
  while (used.has(String(n))) n += 1;
  const reference = `[^${n}]`;
  // `text` va a capo con "\n", come le posizioni del documento. La riga vuota
  // davanti alla definizione si conta col richiamo già scritto: in fondo alla
  // nota sta lui sull'ultima riga.
  const nl = "\n";
  const at = besideWikilink(state, state.selection.main).to;
  const called = `${text.slice(0, at)}${reference}${text.slice(at)}`;
  const tail = called.endsWith(`${nl}${nl}`) ? "" : called.endsWith(nl) ? nl : `${nl}${nl}`;
  const definition = `${tail}${reference}: `;
  dispatch(state.update({
    changes: [{ from: at, insert: reference }, { from: state.doc.length, insert: withLineBreaks(state, definition) }],
    selection: EditorSelection.cursor(state.doc.length + reference.length + definition.length),
    scrollIntoView: true,
    userEvent: "input",
  }));
  return true;
};

const FOOTNOTE_DEFINITION = /^\[\^([^\]\s]+)\]:/;
const FOOTNOTE_REFERENCE = /\[\^([^\]\s]+)\]/g;

/// Un `[^…]` che comincia a `from` della riga è sintassi: non sta nel codice
/// (in riga o recintato) e la sua parentesi non segue un backslash. Il testo
/// letterale non è un richiamo, e un comando che li toglie non lo tocca.
function syntaxAt(state: EditorState, line: Line, at: number): boolean {
  let slashes = 0;
  while (at - slashes - 1 >= 0 && line.text[at - slashes - 1] === "\\") slashes++;
  return slashes % 2 === 0 && !isStrictlyInsideCode(state, line.from + at + 1);
}

/// La definizione `[^id]: …` che apre la riga, se è sintassi.
function definitionOn(state: EditorState, line: Line): string | null {
  const match = FOOTNOTE_DEFINITION.exec(line.text);
  return match && syntaxAt(state, line, 0) ? match[1]! : null;
}

/// La nota a piè di pagina sotto `pos`: il richiamo `[^id]` che lo contiene
/// (i bordi compresi), o la riga della definizione `[^id]: …`.
export function footnoteAt(state: EditorState, pos: number): string | null {
  const line = state.doc.lineAt(pos);
  const definition = definitionOn(state, line);
  if (definition !== null) return definition;
  for (const match of line.text.matchAll(FOOTNOTE_REFERENCE)) {
    const from = line.from + match.index;
    if (pos >= from && pos <= from + match[0].length && syntaxAt(state, line, match.index)) return match[1]!;
  }
  return null;
}

/// L'ultima riga della definizione che comincia su `line`: le righe rientrate
/// che la seguono, e dopo righe vuote i blocchi rientrati di quattro spazi (o
/// una tabulazione) che continuano la stessa nota, come li legge il provider.
function definitionEnd(doc: EditorState["doc"], line: Line): Line {
  let last = line;
  for (let n = line.number + 1; n <= doc.lines; n++) {
    const next = doc.line(n);
    if (next.text.trim() === "") continue;
    const continues = n === last.number + 1 ? /^(\t| {2,})/ : /^(\t| {4})/;
    if (!continues.test(next.text)) break;
    last = next;
  }
  return last;
}

/// Toglie la nota a piè di pagina sotto `pos`: ogni suo richiamo e la sua
/// definizione con le righe rientrate che la continuano. Se la definizione
/// chiudeva il documento, se ne vanno anche le righe vuote che la
/// precedevano.
export function deleteFootnoteAt(pos: number): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const id = footnoteAt(state, pos);
    if (id === null) return false;
    const doc = state.doc;
    const changes: { from: number; to: number; insert?: string }[] = [];
    for (let n = 1; n <= doc.lines; n++) {
      const line = doc.line(n);
      if (definitionOn(state, line) === id) {
        const last = definitionEnd(doc, line);
        let from = line.from;
        // Le righe vuote dopo la nota se ne vanno con lei: quella prima resta
        // a separare ciò che la circondava.
        let end = last;
        while (end.number < doc.lines && doc.line(end.number + 1).text.trim() === "") end = doc.line(end.number + 1);
        let to = end.number < doc.lines ? end.to + 1 : end.to;
        let insert = "";
        if (doc.sliceString(to).trim() === "") {
          let before = line.number - 1;
          while (before >= 1 && doc.line(before).text.trim() === "") before--;
          from = before >= 1 ? doc.line(before).to : 0;
          to = doc.length;
          insert = before >= 1 && doc.sliceString(doc.length - 1) === "\n" ? state.lineBreak : "";
        }
        changes.push({ from, to, insert });
        n = last.number;
        continue;
      }
      for (const match of line.text.matchAll(FOOTNOTE_REFERENCE)) {
        if (match[1] !== id || !syntaxAt(state, line, match.index)) continue;
        changes.push({ from: line.from + match.index, to: line.from + match.index + match[0].length });
      }
    }
    dispatch(state.update({ changes, scrollIntoView: true, userEvent: "delete" }));
    return true;
  };
}

const deleteFootnote: StateCommand = (target) => deleteFootnoteAt(target.state.selection.main.head)(target);

// ── Immagini remote ──────────────────────────────────────────────────────────

/// Riscrive verso `link` ogni immagine che nomina `url`: la destinazione in
/// riga e la definizione di un riferimento che soltanto immagini usano. L'alt,
/// il titolo e i link verso la stessa pagina restano. È il seguito di
/// «Scarica nel vault» (L04): il file c'è, e la nota smette di chiederlo alla
/// rete. Una battuta sola, annullabile.
export function relinkImage(url: string, link: string): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const destination = linkDestination(link);
    const changes: { from: number; to: number; insert: string }[] = [];
    const imageLabels = new Set<string>();
    const linkLabels = new Set<string>();
    const definitions: { label: string; from: number; to: number }[] = [];
    const names = (target: SyntaxNode | null) => target !== null && decodeDestination(state.doc.sliceString(target.from, target.to)) === url;
    syntaxTree(state).iterate({
      enter(node) {
        if (node.name === "LinkReference") {
          const label = node.node.getChild("LinkLabel");
          const target = node.node.getChild("URL");
          if (label && target && names(target)) {
            definitions.push({ label: normalizeLabel(state.doc.sliceString(label.from + 1, label.to - 1)), from: target.from, to: target.to });
          }
          return false;
        }
        if (node.name !== "Image" && node.name !== "Link") return;
        const marks = node.node.getChildren("LinkMark");
        const closer = marks.find((mark) => state.doc.sliceString(mark.from, mark.from + 1) === "]");
        if (!marks[0] || !closer) return;
        if (marks.some((mark) => mark.from > closer.from && state.doc.sliceString(mark.from, mark.from + 1) === "(")) {
          const target = node.node.getChild("URL");
          if (node.name === "Image" && target && names(target)) changes.push({ from: target.from, to: target.to, insert: destination });
          return;
        }
        const reference = node.node.getChild("LinkLabel");
        const label = (reference ? state.doc.sliceString(reference.from + 1, reference.to - 1) : "") || state.doc.sliceString(marks[0].to, closer.from);
        (node.name === "Image" ? imageLabels : linkLabels).add(normalizeLabel(label));
      },
    });
    for (const definition of definitions) {
      if (imageLabels.has(definition.label) && !linkLabels.has(definition.label)) {
        changes.push({ from: definition.from, to: definition.to, insert: destination });
      }
    }
    if (!changes.length) return false;
    dispatch(state.update({ changes, userEvent: "input" }));
    return true;
  };
}

// ── Pulizia ──────────────────────────────────────────────────────────────────

const FORMATTED = nodeSet("StrongEmphasis", "Emphasis", "Strikethrough", "InlineCode");
const MARKS = nodeSet("EmphasisMark", "StrikethroughMark", "CodeMark");

/// Toglie la formattazione in riga: i marcatori dei tratti che la selezione
/// contiene per intero, e di quelli che la contengono. Un tratto preso a
/// metà resta com'è: togliergli un marcatore solo lo romperebbe.
const clearFormatting: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const specs: { from: number; to: number }[] = [];
  const seen = new Set<number>();
  const strip = (node: SyntaxNode) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (MARKS.has(child.name) && !seen.has(child.from)) {
        seen.add(child.from);
        specs.push({ from: child.from, to: child.to });
      }
    }
  };
  for (const range of state.selection.ranges) {
    const tree = syntaxTree(state);
    for (let node: SyntaxNode | null = tree.resolveInner(range.from, 1); node; node = node.parent) {
      if (FORMATTED.has(node.name) && node.from <= range.from && range.to <= node.to) strip(node);
    }
    if (!range.empty) {
      tree.iterate({
        from: range.from,
        to: range.to,
        enter: (ref) => {
          if (FORMATTED.has(ref.name) && range.from <= ref.from && ref.to <= range.to) strip(ref.node);
        },
      });
    }
    // `==` e `%%`, che l'albero non conosce, riga per riga: stessi due casi.
    // Nel codice sono testo, e in `{==passo==}` sono di un commento.
    for (let line = state.doc.lineAt(range.from); ; line = state.doc.line(line.number + 1)) {
      for (const pattern of [HIGHLIGHT_PAIR, COMMENT_PAIR]) {
        for (const match of line.text.matchAll(pattern)) {
          const from = line.from + match.index;
          const to = from + match[0].length;
          const contains = from <= range.from && range.to <= to;
          const within = range.from <= from && to <= range.to;
          if (!(contains || within) || seen.has(from) || isStrictlyInsideCode(state, from + 1)) continue;
          if (state.doc.sliceString(Math.max(0, from - 1), from) === "{" && state.doc.sliceString(to, to + 1) === "}") continue;
          seen.add(from);
          specs.push({ from, to: from + 2 }, { from: to - 2, to });
        }
      }
      if (line.to >= range.to) break;
    }
  }
  specs.sort((a, b) => a.from - b.from);
  return dispatchChanges(state, dispatch, specs);
};

// ── Il catalogo ──────────────────────────────────────────────────────────────

const inTable = (state: EditorState) => enclosing(state, TABLE) !== null ||
  (() => {
    const line = state.doc.lineAt(state.selection.main.head);
    for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(line.from, 1); n; n = n.parent) {
      if (n.name === "Table") return true;
    }
    return false;
  })();

function tableAction(run: StateCommand): MarkdownAction {
  return { run, applicable: (state) => inTable(state) && wouldRun(run)(state) };
}

/// «Colore» (K1): un'azione per colore del testo e del fondo, e
/// «Predefinito» che lo toglie. Premuta quando il tratto ha quel colore.
function colorActions(): [string, MarkdownAction][] {
  const entries: [string, MarkdownAction][] = [];
  for (const [kind, prefix] of [["text", "markdown.color"], ["fill", "markdown.background"]] as const) {
    for (const color of [null, ...CONTENT_COLORS]) {
      entries.push([`${prefix}.${color ?? "default"}`, {
        run: perBlock(setContentColor(kind, color), true, colorPieces),
        active: (state) => colorsAt(state)[kind] === color,
        applicable: colorApplies(kind, color),
        prose: true,
      }]);
    }
  }
  return entries;
}

function heading(level: number): MarkdownAction {
  return { run: setHeading(level), active: headingActive(level), prose: true };
}

/// «Larghezza piena» e «Carattere» della pagina (P6, P7), dal menu del
/// riquadro: scrivono `cssclasses` come il menu «…» della testata. Premute
/// quando la nota ha già quella classe (il carattere del tema: quando non ne
/// ha nessuno); spente dove la testata non scrive.
function pageActions(): [string, MarkdownAction][] {
  const applicable = (state: EditorState) => writablePageClasses(state) !== null;
  const has = (name: string) => (state: EditorState) => writablePageClasses(state)?.includes(name) ?? false;
  const themed = (state: EditorState) => !PAGE_FONTS.some((font) => has(font)(state));
  return [
    [PAGE_WIDE_ACTION, { run: changePageClasses({ toggle: "wide" }), active: has("wide"), applicable }],
    [pageFontAction(null), { run: changePageClasses({ font: null }), active: themed, applicable }],
    ...PAGE_FONTS.map((font): [string, MarkdownAction] =>
      [pageFontAction(font), { run: changePageClasses({ font }), active: has(font), applicable }]),
  ];
}

/// Id → azione. L'ordine non conta: quello della barra è della dichiarazione
/// del plugin.
const ACTIONS: readonly (readonly [string, MarkdownAction])[] = [
  ["markdown.paragraph", { run: setHeading(0), active: headingActive(0), prose: true }],
  ["markdown.heading.1", heading(1)],
  ["markdown.heading.2", heading(2)],
  ["markdown.heading.3", heading(3)],
  ["markdown.heading.4", heading(4)],
  ["markdown.heading.5", heading(5)],
  ["markdown.heading.6", heading(6)],
  ["markdown.bold", { run: toggleBold, active: pressed("strong"), prose: true, chord: "Mod-b" }],
  ["markdown.italic", { run: toggleItalic, active: pressed("em"), prose: true, chord: "Mod-i" }],
  ["markdown.strikethrough", {
    run: toggleStrikethrough,
    active: pressed("strike"),
    prose: true,
    chord: "Mod-Shift-x",
  }],
  ["markdown.underline", { run: toggleUnderline, active: pressed("underline"), prose: true, chord: "Mod-u" }],
  ["markdown.superscript", { run: toggleSuperscript, active: pressed("sup"), prose: true }],
  ["markdown.subscript", { run: toggleSubscript, active: pressed("sub"), prose: true }],
  ["markdown.highlight", { run: toggleHighlight, active: pressed("highlight"), prose: true }],
  ["markdown.code", { run: toggleInlineCode, active: pressed("code"), chord: "Mod-`" }],
  ["markdown.math", { run: toggleInlineMath, active: pressed("math"), prose: true }],
  [EDIT_FORMULA_ACTION, { run: editFormulaCommand, applicable: formulaAtCursor, chord: EDIT_FORMULA_CHORD }],
  ["markdown.comment", { run: toggleComment, active: pressed("comment"), prose: true }],
  ["markdown.clear", { run: clearFormatting, applicable: wouldRun(clearFormatting), prose: true }],
  ["markdown.link", { run: perBlock(toggleLink), applicable: (state) => !inWikilink(state), active: pressed("link"), prose: true }],
  ["markdown.wikilink", {
    run: toggleWikilink,
    active: pressed("wikilink"),
    prose: true,
    chord: "Mod-k",
    withParams: (params) => {
      if (!given(params)) return toggleWikilink;
      const target = linkTarget(params["target"]);
      return target === null ? null : insertInline(`[[${target}]]`);
    },
  }],
  ["markdown.embed", {
    run: toggleEmbed,
    active: pressed("embed"),
    prose: true,
    withParams: (params) => {
      if (!given(params)) return toggleEmbed;
      const target = linkTarget(params["target"]);
      return target === null ? null : insertInline(`![[${target}]]`);
    },
  }],
  ["markdown.image", { run: perBlock(insertImage), prose: true }],
  ["markdown.footnote", { run: insertFootnote, prose: true }],
  ["markdown.footnote.delete", {
    run: deleteFootnote,
    applicable: (state) => footnoteAt(state, state.selection.main.head) !== null,
  }],
  ["markdown.list.bullet", {
    run: toggleBulletList,
    active: listActive("bullet"),
    prose: true,
    chord: "Mod-Shift-8",
  }],
  ["markdown.list.ordered", {
    run: toggleOrderedList,
    active: listActive("ordered"),
    prose: true,
    chord: "Mod-Shift-7",
  }],
  ["markdown.list.task", { run: toggleTaskList, active: listActive("task"), prose: true }],
  ["markdown.list.indent", { run: indentListItem, applicable: wouldRun(indentListItem), prose: true, chord: "Tab" }],
  ["markdown.list.dedent", {
    run: dedentListItem,
    applicable: wouldRun(dedentListItem),
    prose: true,
    chord: "Shift-Tab",
  }],
  ["markdown.quote", { run: toggleQuote, active: quoteActive, prose: true }],
  ["markdown.callout", {
    run: insertCallout,
    active: calloutActive,
    prose: true,
    withParams: (params) => {
      if (!given(params)) return insertCallout;
      const type = params["type"];
      return typeof type === "string" && (CALLOUT_TYPES as readonly string[]).includes(type) ? calloutOf(type) : null;
    },
  }],
  ["markdown.details", { run: insertDetails, prose: true }],
  ["markdown.columns", {
    run: insertColumns,
    prose: true,
    withParams: (params) => {
      if (!given(params)) return insertColumns;
      const count = params["count"];
      return typeof count === "number" && Number.isInteger(count) && count >= 2 && count <= 4 ? columnsOf(count) : null;
    },
  }],
  ["markdown.codeblock", {
    run: toggleCodeBlock,
    active: (s) => enclosingCodeFence(s) !== null,
    withParams: (params) => {
      if (!given(params)) return toggleCodeBlock;
      const language = params["language"];
      return typeof language === "string" && /^[\w+#.-]{0,32}$/.test(language) ? codeBlockIn(language) : null;
    },
  }],
  ["markdown.mathblock", { run: toggleMathBlock, active: (s) => enclosingMathFence(s) !== null, prose: true }],
  ["markdown.diagram", {
    run: insertDiagram,
    prose: true,
    withParams: (params) => {
      if (!given(params)) return insertDiagram;
      return typeof params["template"] === "string" ? diagramOf(params["template"]) : null;
    },
  }],
  ["markdown.rule", { run: insertRule, prose: true }],
  ["markdown.toc", { run: insertToc, prose: true }],
  ["markdown.mention", { run: insertMention, prose: true }],
  ["markdown.date", {
    run: insertMention,
    prose: true,
    // La data detta: il link alla sua giornaliera, che la superficie sa dove
    // sta (`target`), col giorno scritto per esteso (`text`).
    withParams: (params) => {
      if (!given(params)) return insertMention;
      const target = linkTarget(params["target"]);
      const text = params["text"];
      return target === null || typeof text !== "string" || /[\]|\r\n]/.test(text) ? null : insertInline(`[[${target}|${text}]]`);
    },
  }],
  ["markdown.linkcard", { run: insertLinkCard, prose: true }],
  ["markdown.table", {
    run: insertTable,
    prose: true,
    withParams: (params) => {
      if (!given(params)) return insertTable;
      const rows = whole(params["rows"] ?? 2, 1, 50);
      const cols = whole(params["cols"] ?? 2, 1, 12);
      return rows === null || cols === null ? null : tableOf(rows, cols);
    },
  }],
  ["markdown.property.add", { run: addProperty, chord: "Mod-;" }],
  ["markdown.property.up", { run: moveProperty(-1), applicable: canMoveProperty(-1), chord: "Alt-ArrowUp" }],
  ["markdown.property.down", { run: moveProperty(1), applicable: canMoveProperty(1), chord: "Alt-ArrowDown" }],
  ["markdown.table.row.before", { ...tableAction(insertTableRow("before")), chord: TABLE_CHORDS["markdown.table.row.before"] }],
  ["markdown.table.row.after", { ...tableAction(insertTableRow("after")), chord: TABLE_CHORDS["markdown.table.row.after"] }],
  ["markdown.table.row.up", { ...tableAction(moveTableRow(-1)), chord: TABLE_CHORDS["markdown.table.row.up"] }],
  ["markdown.table.row.down", { ...tableAction(moveTableRow(1)), chord: TABLE_CHORDS["markdown.table.row.down"] }],
  ["markdown.table.row.delete", { ...tableAction(deleteTableRow), chord: TABLE_CHORDS["markdown.table.row.delete"] }],
  ["markdown.table.column.before", { ...tableAction(insertTableColumn("before")), chord: TABLE_CHORDS["markdown.table.column.before"] }],
  ["markdown.table.column.after", { ...tableAction(insertTableColumn("after")), chord: TABLE_CHORDS["markdown.table.column.after"] }],
  ["markdown.table.column.left", { ...tableAction(moveTableColumn(-1)), chord: TABLE_CHORDS["markdown.table.column.left"] }],
  ["markdown.table.column.right", { ...tableAction(moveTableColumn(1)), chord: TABLE_CHORDS["markdown.table.column.right"] }],
  ["markdown.table.column.delete", { ...tableAction(deleteTableColumn), chord: TABLE_CHORDS["markdown.table.column.delete"] }],
  ["markdown.table.sort.ascending", { ...tableAction(sortTableRows(1)), chord: TABLE_CHORDS["markdown.table.sort.ascending"] }],
  ["markdown.table.sort.descending", { ...tableAction(sortTableRows(-1)), chord: TABLE_CHORDS["markdown.table.sort.descending"] }],
  ...colorActions(),
  ...pageActions(),
];

export const MARKDOWN_ACTIONS: ReadonlyMap<string, MarkdownAction> = new Map(ACTIONS.map(([id, action]) => {
  const { withParams } = action;
  const run = besideAddress(action.run);
  if (!withParams) return [id, { ...action, run }];
  return [id, {
    ...action,
    run,
    withParams: (params) => {
      const command = withParams(params);
      return command && (command === action.run ? run : besideAddress(command));
    },
  }];
}));

/// Le azioni che riscrivono un blocco o ne inseriscono uno: sulle righe delle
/// proprietà romperebbero lo YAML, e lì sono spente.
const BODY_ACTIONS: ReadonlySet<MarkdownAction | undefined> = new Set([
  "markdown.paragraph", ...[1, 2, 3, 4, 5, 6].map((level) => `markdown.heading.${level}`),
  "markdown.list.bullet", "markdown.list.ordered", "markdown.list.task", "markdown.quote", "markdown.callout",
  "markdown.details", "markdown.columns", "markdown.codeblock", "markdown.mathblock", "markdown.diagram",
  "markdown.rule", "markdown.toc", "markdown.linkcard", "markdown.table", "markdown.footnote",
].map((id) => MARKDOWN_ACTIONS.get(id)));

/// Lo stato di un'azione del catalogo, già deciso per chi non scrive (sola
/// lettura, modalità di lettura: lo decide chi chiama).
export function markdownActionState(
  action: MarkdownAction,
  state: EditorState,
): { enabled: boolean; active: boolean | null } {
  const head = state.selection.main.head;
  const literal = action.prose === true && isStrictlyInsideCode(state, head);
  const enabled = !literal && !(BODY_ACTIONS.has(action) && touchesHeader(state)) && (action.applicable?.(state) ?? true);
  const active = action.active ? enabled && action.active(state) : null;
  return { enabled, active };
}
