// Strumenti forme (rettangolo, ellisse, linea, freccia) per il PDF (T21).
import type { PdfMarkDraft } from "../annotations";
import { PDF_HAND } from "../hand";
import type { PdfPointHit, PdfToolContext } from "./context";

function snapAngle(dx: number, dy: number): readonly [number, number] {
  const len = Math.hypot(dx, dy);
  if (len === 0) return [0, 0];
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return [Math.cos(angle) * len, Math.sin(angle) * len];
}

export function down(ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit): void {
  if (!ctx.annotations || !ctx.annotations.store.writable()) return;
  const kind = PDF_HAND.tool;
  if (kind !== "rect" && kind !== "ellipse" && kind !== "line" && kind !== "arrow") return;

  const style = PDF_HAND.style.shape;
  const x0 = hit.x;
  const y0 = hit.y;
  let x1 = x0;
  let y1 = y0;
  let shift = e.shiftKey;

  /// La forma com'è adesso; `null` finché è troppo piccola per restare.
  const current = (): PdfMarkDraft | null => {
    let dx = x1 - x0;
    let dy = y1 - y0;
    if (Math.hypot(dx, dy) < 2) return null;
    if (kind === "line" || kind === "arrow") {
      if (shift) [dx, dy] = snapAngle(dx, dy);
      return { k: kind, c: style.c, s: style.s, x: x0, y: y0, x2: x0 + dx, y2: y0 + dy };
    }
    if (shift) {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * side;
      dy = Math.sign(dy || 1) * side;
    }
    return {
      k: kind,
      c: style.c,
      s: style.s,
      x: Math.min(x0, x0 + dx),
      y: Math.min(y0, y0 + dy),
      w: Math.abs(dx),
      h: Math.abs(dy),
    };
  };

  // La forma si vede mentre si tira (`pdkShape` del simulatore, `.pdk-draft`).
  ctx.drag(
    e,
    (ev) => {
      const next = ctx.pageAtEvent(ev);
      if (!next || next.pageIndex !== hit.pageIndex) return;
      x1 = next.x;
      y1 = next.y;
      shift = ev.shiftKey;
      ctx.draft(hit.pageIndex, current());
    },
    (cancelled) => {
      const mark = cancelled || !ctx.annotations ? null : current();
      if (mark) ctx.commit(hit.pageIndex + 1, mark);
      else ctx.draft(hit.pageIndex, null);
    },
  );
}
