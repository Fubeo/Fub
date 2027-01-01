// La scrittura «Live»: le pillole intere e le cancellazioni di ciò che è nascosto.
import { type EditorState } from "@codemirror/state";
import {
  CharCategory,
  EditorSelection,
  findClusterBreak,
  RangeSet,
  type TransactionSpec,
} from "@codemirror/state";
import type { Decoration, EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { signsHidden } from "../../live-reveal";
import { blockPrefixAt, OPENING_SIGNS } from "./block-prefix";
import { FOOTNOTE_DEFINITION } from "./grammar";
import { Coverage, grownSpan, SpanIndex } from "./live-spans";
import type { LiveDeco, LiveDecoKind } from "./livepreview-model";

/// Le decorazioni che una pastiglia può attraversare: quelle di riga, e il
/// barrato della voce fatta, che finisce col fine riga (dove la pastiglia, se
/// continua, va comunque a capo).
export const LINE_KINDS: ReadonlySet<LiveDecoKind> = new Set(["quote-line", "codeblock-line", "callout-line", "fence-shown", "code-tools", "done"]);

/// La pastiglia della scadenza, allargata finché non taglia più niente.
///
/// Un segno che ne attraversa il bordo — il codice in cui sta la data, il
/// wikilink che la porta, i suoi segni nascosti, un evidenziato — spezzerebbe
/// la pastiglia in due toppe: CodeMirror chiude e riapre il segno che finisce
/// prima. Così la pastiglia prende per intero l'elemento che tocca, come in
/// Lettura (`markTaskDues`): sta dentro un elemento che la contiene o
/// contiene quelli che tocca, mai a cavallo.
///
/// E un elemento di cui la pastiglia copre tutto ciò che si vede (il codice
/// `` `📅 2026-11-16` `` fuori dalla riga del cursore) sta dentro di lei, coi
/// suoi segni nascosti: intorno, il suo fondo farebbe una toppa sulla toppa.
export function wholePill(pill: LiveDeco, others: readonly LiveDeco[]): LiveDeco {
  let { from, to } = pill;
  const marks = others.filter((d) => d !== pill && !LINE_KINDS.has(d.kind) && d.from < d.to);
  const hides = marks.filter((d) => d.kind === "hide");
  // I tratti nascosti uniti: un tratto è nascosto se uno solo lo copre.
  const hidden = new Coverage(hides);
  const grow = () => ({ from, to } = grownSpan(from, to, marks));
  grow();
  const covered = marks.some((other) => other.kind !== "hide" && other.from <= from && to <= other.to
    && hidden.covers(other.from, from) && hidden.covers(to, other.to));
  if (covered) {
    for (let moved = true; moved; ) {
      moved = false;
      for (const hide of hides) {
        if (hide.to === from) { from = hide.from; moved = true; }
        if (hide.from === to) { to = hide.to; moved = true; }
      }
    }
    grow();
  }
  return { ...pill, from, to };
}

/// Le pastiglie intere (`wholePill`), guardando per ognuna soltanto i segni
/// del suo compito: un segno in riga non esce dal paragrafo, e il paragrafo
/// di un compito comincia alla riga della casella. I segni si ordinano una
/// volta, e ogni pastiglia ne legge solo il tratto suo: nella battuta da 4 ms
/// non si scorre tutto il viewport per ogni compito.
export function wholePills(
  pills: readonly { pill: LiveDeco; from: number; to: number }[],
  decos: readonly LiveDeco[],
): LiveDeco[] {
  if (pills.length === 0) return [];
  const sorted = decos.filter((d) => d.from < d.to && !LINE_KINDS.has(d.kind)).sort((a, b) => a.from - b.from);
  return pills.map(({ pill, from, to }) => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sorted[middle]!.from < from) low = middle + 1;
      else high = middle;
    }
    const near: LiveDeco[] = [];
    for (let at = low; at < sorted.length && sorted[at]!.from <= to; at++) near.push(sorted[at]!);
    return wholePill(pill, near);
  });
}

const REPLACED: ReadonlySet<LiveDecoKind> = new Set(["hide", "math", "entity", "image", "cell-value", "embed-icon", "link-pill", "footnote-back"]);

/// La punteggiatura che non comincia una riga.
const TRAILING_PUNCTUATION = /^[,.;:!?)\]»”’]+/;

/// Un pezzo sostituito (un segno nascosto, una formula, un'immagine, una
/// pastiglia) seguito da punteggiatura non va a capo da solo: la lettera prima
/// del pezzo, il pezzo e la punteggiatura stanno sotto un `cm-fub-nobreak`.
export function keepPunctuation(doc: EditorState["doc"], out: LiveDeco[]): void {
  const glued: LiveDeco[] = [];
  // Letti una volta: i pezzi sostituiti, e dove finisce uno stile. Una
  // lettera che finisce in `d.from` sta sotto uno stile che finisce entro
  // `d.from` soltanto se lo stile finisce proprio lì e non è vuoto.
  let replaced: SpanIndex | null = null;
  let styleEnds: Set<number> | null = null;
  for (const d of out) {
    if (!REPLACED.has(d.kind)) continue;
    if (d.from === d.to) continue;
    const line = doc.lineAt(d.from);
    if (d.to > line.to) continue;
    const after = TRAILING_PUNCTUATION.exec(doc.sliceString(d.to, Math.min(line.to, d.to + 8)));
    if (!after) continue;
    // La lettera prima, se c'è, nessun altro pezzo la sostituisce e nessuno
    // stile finisce su di lei: uno stile tagliato in due mostra il suo fondo
    // e il suo margine due volte («ricordar e»).
    // Un'emoji si prende intera: a metà il segno le passerebbe in mezzo.
    const letter = line.from + findClusterBreak(line.text, d.from - line.from, false);
    replaced ??= new SpanIndex(out.filter((o) => REPLACED.has(o.kind)));
    styleEnds ??= new Set(out.filter((o) => !REPLACED.has(o.kind) && o.kind !== "nobreak" && o.from < o.to).map((o) => o.to));
    const free = letter < d.from && !/\s/.test(doc.sliceString(letter, d.from))
      && !replaced.covers(letter)
      && !styleEnds.has(d.from);
    const before = free ? letter : d.from;
    glued.push({ from: before, to: d.to + after[0].length, kind: "nobreak" });
  }
  out.push(...glued);
}

/// Gli elementi in riga che hanno un segno d'apertura e uno di chiusura come
/// figli, e il nome di quei segni.
const MARKED_ELEMENTS: Readonly<Record<string, string>> = {
  StrongEmphasis: "EmphasisMark",
  Emphasis: "EmphasisMark",
  Strikethrough: "StrikethroughMark",
  Superscript: "SuperscriptMark",
  Subscript: "SubscriptMark",
  InlineCode: "CodeMark",
};

function isHidden(hidden: RangeSet<Decoration>, mark: { from: number; to: number }): boolean {
  let found = false;
  hidden.between(mark.from, mark.to, (from, to) => { if (from <= mark.from && mark.to <= to) found = true; });
  return found;
}

/// L'elemento coi segni nascosti il cui contenuto è esattamente `from`–`to`: è quello
/// che una cancellazione lascerebbe vuoto.
function elementOfContent(state: EditorState, hidden: RangeSet<Decoration>, from: number, to: number): { from: number; to: number } | null {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, 1); node; node = node.parent) {
    const mark = MARKED_ELEMENTS[node.name];
    if (!mark) continue;
    const marks = node.getChildren(mark);
    if (marks.length >= 2 && marks[0]!.to === from && marks[marks.length - 1]!.from === to) return isHidden(hidden, marks[0]!) ? node : null;
    if (node.from < from && to < node.to) return null;
  }
  return null;
}

/// Backspace a inizio testo della definizione di una nota coi segni nascosti:
/// toglierebbe `]: ` e lascerebbe `[^1`. Come in Word non fa niente, e se la
/// nota è vuota la toglie intera. `false` se non è questo il caso.
export function footnoteStart(view: EditorView): boolean {
  const { state } = view;
  const { ranges, main } = state.selection;
  if (!signsHidden(state) || ranges.length > 1 || !main.empty) return false;
  const line = state.doc.lineAt(main.head);
  const start = FOOTNOTE_DEFINITION.exec(line.text)?.[0].length;
  if (start === undefined || main.head !== line.from + start) return false;
  if (start === line.length) view.dispatch({ changes: { from: line.from, to: line.to }, userEvent: "delete.backward", scrollIntoView: true });
  return true;
}

/// I segni che chiudono dei formati, con l'indirizzo nascosto del blocco.
const CLOSING_SIGNS = /^(?:[*_~^=]|<\/[a-z]+>)*(?:(?:\s*\n|[ \t])\^[a-z0-9-]+[ \t]*)?$/i;

/// L'unione di due righe da un cursore a capo riga in `pos`, dopo aver saltato
/// i segni nascosti fra `head` e `pos`: due formati uguali che si incontrano
/// diventano uno (`keep-marks.ts`), e il prefisso nascosto della riga dopo se
/// ne va con l'a capo. `blocked` se quei segni non sono di un formato (il
/// prefisso di un blocco, un commento) o non c'è niente da unire; `special` se
/// il tasto di sempre farebbe altro.
function joinAtEdge(state: EditorState, head: number, pos: number, forward: boolean) {
  const line = state.doc.lineAt(pos);
  let special = false;
  let blocked = false;
  if (pos !== head) {
    const signs = state.doc.sliceString(Math.min(pos, head), Math.max(pos, head));
    // In cima alla nota, e in fondo dopo un indirizzo, non c'è niente da unire.
    const edge = forward ? pos === state.doc.length && /\^[a-z0-9-]+[ \t]*$/i.test(signs) : pos === 0;
    if (!edge && (forward ? CLOSING_SIGNS : OPENING_SIGNS).test(signs)) special = true;
    else blocked = true;
  }
  const next = forward && signsHidden(state) && line.text.trim() && line.number < state.doc.lines ? blockPrefixAt(state, state.doc.line(line.number + 1)) : null;
  if (next) special = true;
  const [from, to] = forward ? [pos, next?.textFrom ?? Math.min(pos + 1, state.doc.length)] : [Math.max(0, pos - 1), pos];
  return { special, blocked, edit: { changes: { from, to }, range: EditorSelection.cursor(from) } };
}

/// La cancellazione di un carattere accanto ai segni nascosti (`hidden`): il
/// cursore salta i segni e cancella la lettera dopo di loro, e una lettera che è tutto il contenuto del suo elemento porta via
/// anche i segni. `null` quando non c'è niente di questo, e vale il tasto di
/// sempre: una selezione, un segno a inizio o fine riga (il prefisso di un
/// blocco), una lettera qualunque.
export function hiddenDeletion(
  state: EditorState,
  hidden: RangeSet<Decoration>,
  forward: boolean,
): TransactionSpec | null {
  if (state.selection.ranges.some((range) => !range.empty)) return null;
  let special = false;
  let blocked = false;
  const result = state.changeByRange((range) => {
    let pos = range.head;
    let skipped = false;
    for (;;) {
      let next = -1;
      hidden.between(pos, pos, (from, to) => {
        if (!forward && to === pos && from < pos) next = from;
        if (forward && from === pos && to > pos) next = to;
      });
      if (next < 0) break;
      pos = next;
      skipped = true;
    }
    const line = state.doc.lineAt(pos);
    if ((!forward && pos === line.from) || (forward && pos === line.to)) {
      // A capo riga un cursore unisce le righe, anche se un altro è accanto a
      // un segno.
      const join = joinAtEdge(state, range.head, pos, forward);
      if (join.special) special = true;
      if (join.blocked) blocked = true;
      return join.edit;
    }
    const column = pos - line.from;
    const from = forward ? pos : line.from + findClusterBreak(line.text, column, false);
    const to = forward ? line.from + findClusterBreak(line.text, column, true) : pos;
    let element = elementOfContent(state, hidden, from, to);
    // `***x***`: l'elemento vuoto è tutto il contenuto di quello che lo
    // contiene, e se ne vanno anche i segni di fuori.
    for (let outer = element; outer; outer = elementOfContent(state, hidden, outer.from, outer.to)) element = outer;
    if (element) {
      special = true;
      return { changes: { from: element.from, to: element.to }, range: EditorSelection.cursor(element.from) };
    }
    if (skipped) special = true;
    return { changes: { from, to }, range: EditorSelection.cursor(from) };
  });
  if (!special || blocked) return null;
  return { ...result, scrollIntoView: true, userEvent: forward ? "delete.forward" : "delete.backward" };
}

/// La cancellazione di una parola (Mod-Backspace, Mod-Canc)
/// accanto ai segni nascosti (`hidden`): il cursore salta i segni e
/// cancella la parola che si vede dopo di loro, come `deleteGroupBackward` e
/// `deleteGroupForward` di CodeMirror, senza entrare nel segno che viene dopo.
/// Senza questo la parola si fermava al segno: un segno nascosto è atomico, e
/// un segno di commento non si cancella da solo (`comments/mask.ts`), quindi
/// il gesto non faceva niente. `null` se nessun cursore sta accanto a un
/// segno, o c'è una selezione: vale il tasto di sempre.
export function hiddenGroupDeletion(
  state: EditorState,
  hidden: RangeSet<Decoration>,
  forward: boolean,
): TransactionSpec | null {
  if (state.selection.ranges.some((range) => !range.empty)) return null;
  const hiddenEdge = (pos: number): boolean => {
    let found = false;
    hidden.between(pos, pos, (from, to) => {
      if ((!forward && to === pos && from < pos) || (forward && from === pos && to > pos)) found = true;
    });
    return found;
  };
  let special = false;
  const result = state.changeByRange((range) => {
    let start = range.head;
    let skipped = false;
    for (;;) {
      let next = -1;
      hidden.between(start, start, (from, to) => {
        if (!forward && to === start && from < start) next = from;
        if (forward && from === start && to > start) next = to;
      });
      if (next < 0) break;
      start = next;
      skipped = true;
    }
    if (skipped) special = true;
    const line = state.doc.lineAt(start);
    // A capo riga dopo i segni non c'è una parola: si uniscono le righe, come
    // con la lettera sola.
    if (skipped && start === (forward ? line.to : line.from)) {
      const join = joinAtEdge(state, range.head, start, forward);
      return join.blocked ? { range } : join.edit;
    }
    const categorize = state.charCategorizer(start);
    let pos = start;
    for (let category: CharCategory | null = null; ;) {
      if (pos === (forward ? line.to : line.from)) {
        if (pos === start && line.number !== (forward ? state.doc.lines : 1)) pos += forward ? 1 : -1;
        break;
      }
      if (pos !== start && hiddenEdge(pos)) break;
      const next = findClusterBreak(line.text, pos - line.from, forward) + line.from;
      const char = line.text.slice(Math.min(pos, next) - line.from, Math.max(pos, next) - line.from);
      const nextCategory = categorize(char);
      if (category !== null && nextCategory !== category) break;
      if (char !== " " || pos !== start) category = nextCategory;
      pos = next;
    }
    if (pos === start) return { range };
    const from = Math.min(pos, start);
    const to = Math.max(pos, start);
    // La parola che è tutto il contenuto del suo elemento porta via anche i
    // segni, come l'ultima lettera: nel file non resta un `****`.
    let element = skipped ? elementOfContent(state, hidden, from, to) : null;
    for (let outer = element; outer; outer = elementOfContent(state, hidden, outer.from, outer.to)) element = outer;
    if (element) return { changes: { from: element.from, to: element.to }, range: EditorSelection.cursor(element.from) };
    return { changes: { from, to }, range: EditorSelection.cursor(from) };
  });
  if (!special) return null;
  return { ...result, scrollIntoView: true, userEvent: forward ? "delete.forward" : "delete.backward" };
}
