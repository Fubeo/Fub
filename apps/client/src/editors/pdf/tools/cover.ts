// Strumento copertura (rettangolo pieno color carta o nero) per il PDF (T21).
import { PDF_HAND } from "../hand";
import type { PdfPointHit, PdfToolContext } from "./context";

export function down(ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit): void {
  if (!ctx.annotations || !ctx.annotations.store.writable()) return;
  const color = PDF_HAND.style.cover.c;
  const x0 = hit.x;
  const y0 = hit.y;
  let x1 = x0;
  let y1 = y0;

  ctx.drag(
    e,
    (ev) => {
      const next = ctx.pageAtEvent(ev);
      if (!next || next.pageIndex !== hit.pageIndex) return;
      x1 = next.x;
      y1 = next.y;
    },
    (cancelled) => {
      if (cancelled || !ctx.annotations) return;
      const w = Math.abs(x1 - x0);
      const h = Math.abs(y1 - y0);
      if (w < 2 || h < 2) return;
      void ctx.annotations.add(hit.pageIndex + 1, {
        k: "cover",
        c: color,
        x: Math.min(x0, x1),
        y: Math.min(y0, y1),
        w,
        h,
      });
    },
  );
}
