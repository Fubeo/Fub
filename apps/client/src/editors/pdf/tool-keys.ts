// I tasti degli attrezzi del PDF: una tabella sola per chi li ascolta (`astuccio.ts`) e per chi li
// mostra (`floating-bar-pdf.ts`).
import type { PdfToolId } from "./hand";

interface PdfToolKey {
  /// La lettera, minuscola.
  readonly key: string;
  readonly shift?: true;
  /// Come si scrive nella lingua di chi legge.
  readonly shown: `pen_case.tool.${"highlighter" | Exclude<PdfToolId, "hi">}.key`;
}

export const PDF_TOOL_KEYS: Readonly<Record<PdfToolId, PdfToolKey>> = {
  select: { key: "v", shown: "pen_case.tool.select.key" },
  hand: { key: "h", shown: "pen_case.tool.hand.key" },
  zoom: { key: "z", shown: "pen_case.tool.zoom.key" },
  pen: { key: "p", shown: "pen_case.tool.pen.key" },
  hi: { key: "p", shift: true, shown: "pen_case.tool.highlighter.key" },
  eraser: { key: "e", shown: "pen_case.tool.eraser.key" },
  lasso: { key: "v", shift: true, shown: "pen_case.tool.lasso.key" },
  rect: { key: "r", shown: "pen_case.tool.rect.key" },
  ellipse: { key: "o", shown: "pen_case.tool.ellipse.key" },
  line: { key: "l", shown: "pen_case.tool.line.key" },
  arrow: { key: "l", shift: true, shown: "pen_case.tool.arrow.key" },
  note: { key: "n", shown: "pen_case.tool.note.key" },
  cover: { key: "c", shown: "pen_case.tool.cover.key" },
};

/// L'attrezzo del tasto premuto, se ce n'è uno.
export function toolOfKey(key: string, shift: boolean): PdfToolId | null {
  const low = key.toLowerCase();
  const found = (Object.keys(PDF_TOOL_KEYS) as PdfToolId[]).find((id) => PDF_TOOL_KEYS[id].key === low && (PDF_TOOL_KEYS[id].shift ?? false) === shift);
  return found ?? null;
}
