// Strumento gomma sul PDF: colpisce segni vivi entro 7 px sullo schermo, attenua con `pdk-out`,
// Esc annulla, all'alzata cancella con un solo `del` (T20).
import type { PdfMark } from "../annotations";
import { findMark } from "../marks";
import type { PdfPointHit, PdfToolContext } from "./context";

export const ERASER_TOLERANCE_PX = 7;

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function markHitAt(mark: PdfMark, x: number, y: number, tol: number): boolean {
  const pad = tol + (mark.s ?? 1) / 2;
  if (mark.pts && mark.pts.length >= 2) {
    if (mark.pts.length === 2) {
      return Math.hypot(x - mark.pts[0]!, y - mark.pts[1]!) <= pad;
    }
    for (let i = 0; i + 3 < mark.pts.length; i += 2) {
      if (distToSegment(x, y, mark.pts[i]!, mark.pts[i + 1]!, mark.pts[i + 2]!, mark.pts[i + 3]!) <= pad) {
        return true;
      }
    }
    return false;
  }
  if (mark.k === "line" || mark.k === "arrow") {
    return distToSegment(x, y, mark.x ?? 0, mark.y ?? 0, mark.x2 ?? 0, mark.y2 ?? 0) <= pad;
  }
  const mx = mark.x ?? 0;
  const my = mark.y ?? 0;
  const mw = mark.w ?? 20;
  const mh = mark.h ?? 20;
  return x >= mx - pad && x <= mx + mw + pad && y >= my - pad && y <= my + mh + pad;
}

export function down(ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit): void {
  if (!ctx.annotations || !ctx.annotations.store.writable()) return;
  const page1Based = hit.pageIndex + 1;
  const tolPts = ERASER_TOLERANCE_PX / Math.max(0.25, ctx.state.zoom);
  const doomed = new Set<string>();
  const rec = ctx.state.pages.get(hit.pageIndex);

  const sweep = (x: number, y: number): void => {
    const items = ctx.annotations?.store.items(page1Based) ?? [];
    for (const item of items) {
      if (doomed.has(item.id)) continue;
      if (markHitAt(item, x, y, tolPts)) {
        doomed.add(item.id);
        if (rec) findMark(rec, item.id)?.classList.add("pdk-out");
      }
    }
  };

  sweep(hit.x, hit.y);

  ctx.drag(
    e,
    (ev) => {
      const next = ctx.pageAtEvent(ev);
      if (!next || next.pageIndex !== hit.pageIndex) return;
      sweep(next.x, next.y);
    },
    (cancelled) => {
      if (rec) {
        for (const id of doomed) findMark(rec, id)?.classList.remove("pdk-out");
      }
      if (!cancelled && doomed.size > 0 && ctx.annotations) {
        void ctx.annotations.del(page1Based, doomed);
      }
    },
  );
}
