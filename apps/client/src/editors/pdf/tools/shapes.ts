// Strumenti forme (rettangolo, ellisse, linea, freccia) (riempiti da T21).
import type { PenId } from "../../../ink/pens";
import type { PdfMarkDraft } from "../annotations";
import type { PdfPointHit, PdfToolContext } from "./context";

export function down(_ctx: PdfToolContext, _e: PointerEvent, _hit: PdfPointHit): void {}

export function fromShape(
  _shape: unknown,
  _pen: PenId,
  _style: { readonly c: string; readonly s: number },
): PdfMarkDraft | null {
  return null;
}
