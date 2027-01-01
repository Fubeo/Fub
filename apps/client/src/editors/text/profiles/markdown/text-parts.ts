// Quali righe di una nota non portano un formato: il codice, le formule, l'HTML,
// i separatori, la riga sotto un titolo sottolineato. Di una tabella lo portano
// le celle, una per una. Lo chiedono il comando che formatta una scelta
// (`format-toggle.ts`) e chi rimette i segni riga per riga (`format-lines.ts`).
import type { Tree } from "@lezer/common";
import type { Line, Text } from "@codemirror/state";

const OPAQUE = new Set(["FencedCode", "CodeBlock", "HTMLBlock", "CommentBlock", "LinkReference", "HorizontalRule"]);

/// Il segno di un richiamo (`> [!note]`), prima del suo titolo.
const CALLOUT = /^[\s>]*>\s*\[![^\]]+\][+-]?\s*/;

export interface FixedLine {
  /// L'ultima riga del blocco.
  readonly last: Line;
  /// Che cos'è: la riga di una tabella, un blocco HTML, un paragrafo che
  /// comincia con una formula grande, o un blocco senza testo da formattare.
  readonly kind: "row" | "html" | "math" | "opaque";
  /// Il testo che porta un formato: le celle della riga.
  readonly cells: readonly { readonly from: number; readonly to: number }[];
}

/// La riga non è testo da formattare tutta: fin dove arriva il suo blocco, e
/// quali tratti lo sono. `null` se è una riga di testo. `tree` è l'albero del
/// testo che in `doc` comincia a `offset`.
export function fixedLine(doc: Text, line: Line, tree: Tree, offset = 0): FixedLine | null {
  const until = (to: number) => doc.lineAt(Math.min(doc.length, Math.max(line.to, offset + to)));
  const first = /[^\s>]/.exec(line.text);
  if (!first) {
    // Una riga vuota in mezzo a un blocco di codice, a un commento o a un
    // `<pre>` è del blocco: ciò che ci si scrive si legge com'è scritto.
    for (let node = tree.resolveInner(line.from - offset, 1); node.parent; node = node.parent) {
      if (OPAQUE.has(node.name) && offset + node.from < line.from && line.to < offset + node.to) return { last: until(node.to), kind: node.name === "HTMLBlock" ? "html" : "opaque", cells: [] };
    }
    return null;
  }
  for (let node = tree.resolveInner(line.from + first.index - offset, 1); node.parent; node = node.parent) {
    // I trattini sotto l'intestazione: le barre di una riga stanno nella riga.
    if (node.name === "TableDelimiter" && node.parent.name === "Table") return { last: line, kind: "opaque", cells: [] };
    if (OPAQUE.has(node.name)) return { last: until(node.to), kind: node.name === "HTMLBlock" ? "html" : "opaque", cells: [] };
    if (node.name === "HeaderMark" && node.parent.name.startsWith("Setext")) return { last: line, kind: "opaque", cells: [] };
    if (node.name === "Paragraph" && /^\$\$/.test(doc.sliceString(offset + node.from, offset + node.from + 2))) return { last: until(node.to), kind: "math", cells: [] };
    if (node.name !== "Table") continue;
    const rows = node.getChildren("TableRow").concat(node.getChildren("TableHeader"));
    const row = rows.find((each) => offset + each.from <= line.to && line.from <= offset + each.to);
    return { last: line, kind: "row", cells: (row?.getChildren("TableCell") ?? []).map((cell) => ({ from: offset + cell.from, to: offset + cell.to })) };
  }
  return null;
}

/// Quanto è lungo il segno del richiamo che la riga apre, o 0.
export function calloutMark(line: Line): number {
  return CALLOUT.exec(line.text)?.[0].length ?? 0;
}
