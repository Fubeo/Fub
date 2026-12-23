// Un formato in una riga che ne diventa due o più: Invio in mezzo a un
// evidenziato, dei paragrafi incollati in un grassetto. Coi segni nascosti
// `==a⏎b==` e `**a⏎⏎b**` non sono più niente, e i segni tornerebbero a vista:
// come in Word ogni riga resta di quel formato, coi suoi segni
// (`==a==⏎==b==`). Il grassetto, il corsivo e il barrato vanno a capo da soli
// dentro il paragrafo, e lì non cambia niente.
import type { ChangeSet, EditorState, Text } from "@codemirror/state";
import type { CursorElement, ElementMarks } from "./cursor-elements";
import { elementsTouching, type FormatElement, twin } from "./format-toggle";
import { markdownGrammar } from "./grammar";
import { FORMATS } from "./hidden-units";
import { calloutMark, fixedLine } from "./text-parts";

const FLOWS: ReadonlySet<FormatElement> = new Set(["strong", "em", "strike"]);
/// Ciò che apre un blocco a inizio riga: resta fuori dal formato.
const OPENS = /^[\s>]*(?:(?:[-*+]|\d{1,9}[.)])\s+(?:\[.\]\s+)?|#{1,6}\s+)?/;
/// Una riga di titolo è un blocco da sola: lì niente va a capo da sé.
const HEADING = /^[\s>]*#{1,6}\s/;
/// I segni e i tag di altri elementi non sono testo.
const SIGNS = /[*_~^=]|<\/?\w+>/g;

export interface PerLine {
  /// Da fare dopo `changes`, nelle posizioni di dopo.
  readonly edits: { from: number; to: number; insert: string }[];
  /// Dove comincia l'apertura di ogni elemento diviso, nelle posizioni di prima.
  readonly split: ReadonlySet<number>;
  /// I punti dove si riapre: il cursore che ci sta va dopo i segni.
  readonly opens: ReadonlySet<number>;
  /// Una riga nuova ancora vuota: ciò che vi si scrive ha ancora quel formato.
  readonly pair: { readonly open: string; readonly close: string; readonly elements: readonly CursorElement[] } | null;
}

/// Ciò che serve perché ogni riga scritta da `changes` in mezzo a un elemento ne
/// abbia i segni. `caret` è il cursore, se è uno solo.
export function perLine(state: EditorState, changes: ChangeSet, caret: number | null): PerLine | null {
  // Quasi ogni tasto finisce qui.
  let lines = false;
  changes.iterChanges((_fromA, _toA, _fromB, _toB, insert) => { if (insert.lines > 1) lines = true; });
  if (!lines) return null;
  const near: { element: FormatElement; marks: ElementMarks }[] = [];
  changes.iterChanges((from, to) => {
    for (const element of FORMATS) {
      for (const marks of elementsTouching(state, Math.max(0, from - 1), Math.min(state.doc.length, to + 1), element)) {
        if (!near.some((seen) => seen.marks.from === marks.from && seen.marks.openTo === marks.openTo)) near.push({ element, marks });
      }
    }
  });
  const found: { element: FormatElement; marks: ElementMarks }[] = [];
  const kept = (from: number, to: number) => changes.touchesRange(from, to) !== "cover" && changes.mapPos(to, -1) - changes.mapPos(from, 1) >= to - from;
  // Un taglio fra due elementi uguali ne fa uno: l'apertura del primo e la
  // chiusura del secondo (`keep-marks.ts`).
  const open: typeof near = [];
  for (const { element, marks } of near.sort((a, b) => a.marks.from - b.marks.from)) {
    const [opens, closes] = [kept(marks.from, marks.openTo), kept(marks.closeFrom, marks.to)];
    if (opens && closes) found.push({ element, marks });
    else if (opens) open.push({ element, marks });
    else if (closes) {
      const mate = [...open].reverse().find((each) => each.element === element);
      if (mate) found.push({ element, marks: { ...mate.marks, closeFrom: marks.closeFrom, to: marks.to } });
    }
  }
  const doc = changes.apply(state.doc);
  const wrote: { from: number; to: number }[] = [];
  changes.iterChanges((_fromA, _toA, from, to, insert) => { if (insert.lines > 1) wrote.push({ from, to }); });
  const edits: PerLine["edits"] = [];
  const split = new Set<number>();
  const opens = new Set<number>();
  const waiting: { element: CursorElement; open: string; close: string }[] = [];
  // Da fuori a dentro: le aperture nello stesso punto restano in quest'ordine, e
  // le chiusure in quello opposto.
  const closes: PerLine["edits"] = [];
  for (const { element, marks } of found.sort((a, b) => a.marks.from - b.marks.from || b.marks.to - a.marks.to)) {
    const open = { from: changes.mapPos(marks.from, 1), to: changes.mapPos(marks.openTo - 1, 1) + 1 };
    const close = { from: changes.mapPos(marks.closeFrom, 1), to: changes.mapPos(marks.to - 1, 1) + 1 };
    if (!wrote.some((span) => open.to <= span.from && span.to <= close.from)) continue;
    const pieces = piecesOf(doc, open.to, close.from);
    const lines = doc.lineAt(close.from).number - doc.lineAt(open.to).number + 1;
    if (lines < 2) continue;
    const whole = pieces.length === lines && !pieces.slice(1).some((piece) => piece.opened);
    if (FLOWS.has(element) && whole && !HEADING.test(doc.lineAt(open.to).text) && !doc.sliceString(open.from, open.to).startsWith("<")) continue;
    split.add(marks.from);
    const signs = { open: doc.sliceString(open.from, open.to), close: doc.sliceString(close.from, close.to) };
    const [first] = pieces;
    const last = pieces[pieces.length - 1];
    // I segni di prima restano dove reggono ancora.
    if (!first || first.from !== open.to) edits.push({ ...open, insert: "" });
    if (!last || last.to !== close.from) closes.unshift({ ...close, insert: "" });
    for (const piece of pieces) {
      if (piece.from !== open.to) { edits.push({ from: piece.from, to: piece.from, insert: signs.open }); opens.add(piece.from); }
      if (piece.to !== close.from) closes.unshift({ from: piece.to, to: piece.to, insert: signs.close });
    }
    const line = doc.lineAt(close.from);
    if (caret === null || caret < line.from || close.from < caret || (last && last.to > line.from)) continue;
    // Fra il cursore e la chiusura soltanto le chiusure di chi sta più dentro.
    if (doc.sliceString(line.from, caret).replace(OPENS, "") || doc.sliceString(caret, close.from).replace(SIGNS, "")) continue;
    waiting.push({ element, ...(twin(element) ?? signs) });
  }
  if (!split.size) return null;
  const pair = waiting.length ? { open: waiting.map((layer) => layer.open).join(""), close: waiting.map((layer) => layer.close).reverse().join(""), elements: waiting.map((layer) => layer.element) } : null;
  return { edits: [...closes, ...edits], split, opens, pair };
}

/// Le righe di `[from, to)` che hanno del testo, senza ciò che apre il blocco né
/// gli spazi ai bordi. `opened`: la riga comincia un blocco suo. Il codice, le
/// formule e i separatori restano fuori, e di una tabella ogni cella è una.
function piecesOf(doc: Text, from: number, to: number): { from: number; to: number; opened: boolean }[] {
  const out: { from: number; to: number; opened: boolean }[] = [];
  const add = (a: number, b: number, opened: boolean) => {
    const start = Math.max(from, a);
    const end = Math.min(to, b);
    const text = doc.sliceString(start, Math.max(start, end));
    if (text.replace(SIGNS, "").trim()) out.push({ from: start + text.length - text.trimStart().length, to: end - text.length + text.trimEnd().length, opened });
  };
  const offset = doc.lineAt(from).from;
  const tree = markdownGrammar.parser.parse(doc.sliceString(offset, doc.lineAt(to).to));
  for (let line = doc.lineAt(from); ; line = doc.line(line.number + 1)) {
    const fixed = fixedLine(doc, line, tree, offset);
    if (fixed) {
      for (const cell of fixed.cells) add(cell.from, cell.to, true);
      line = fixed.last;
    } else {
      const skip = line.from < from ? 0 : Math.max(OPENS.exec(line.text)![0].length, calloutMark(line));
      add(line.from + skip, line.to, line.text.slice(0, skip).trim() !== "");
    }
    if (line.to >= to) return out;
  }
}
