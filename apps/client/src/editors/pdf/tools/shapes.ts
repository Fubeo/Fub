// Le forme (rettangolo, ellisse, linea, freccia) e la copertura sul PDF, `pdkShape` del simulatore (T21): si
// tirano da un angolo all'altro e si vedono intanto (`.pdk-draft`). Maiusc le tiene regolari: a passi di 45
// gradi le linee, col lato più corto il rettangolo e l'ellisse. Fuori dalla pagina si fermano al suo bordo.
import type { PdfMarkDraft } from "../annotations";
import { PDF_HAND } from "../hand";
import { clamp, type PdfPointHit, type PdfToolContext } from "./context";

/// Sotto questa misura, in pixel dello schermo, non si posa niente.
const SMALLEST_PX = 4;

export function down(ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit): void {
  if (!ctx.annotations || !ctx.annotations.store.writable()) return;
  const kind = PDF_HAND.tool;
  if (kind !== "rect" && kind !== "ellipse" && kind !== "line" && kind !== "arrow" && kind !== "cover") return;
  const flat = kind === "line" || kind === "arrow";
  const look = kind === "cover" ? { c: PDF_HAND.style.cover.c } : { c: PDF_HAND.style.shape.c, s: PDF_HAND.style.shape.s };
  let to: PdfPointHit = hit;
  let shift = e.shiftKey;

  /// La forma com'è adesso; `null` finché è troppo piccola per restare.
  const current = (): PdfMarkDraft | null => {
    let dx = to.x - hit.x;
    let dy = to.y - hit.y;
    if (flat) {
      if (shift) {
        const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        const length = Math.hypot(dx, dy);
        dx = length * Math.cos(angle);
        dy = length * Math.sin(angle);
      }
      const x2 = clamp(hit.x + dx, 0, hit.w);
      const y2 = clamp(hit.y + dy, 0, hit.h);
      if (Math.hypot(x2 - hit.x, y2 - hit.y) * hit.zp < SMALLEST_PX) return null;
      return { k: kind, ...look, x: hit.x, y: hit.y, x2, y2 };
    }
    if (shift && kind !== "cover") {
      const side = Math.min(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx) * side;
      dy = Math.sign(dy) * side;
    }
    const w = Math.abs(dx);
    const h = Math.abs(dy);
    if (w === 0 || h === 0 || Math.max(w, h) * hit.zp < SMALLEST_PX) return null;
    return { k: kind, ...look, x: Math.min(hit.x, hit.x + dx), y: Math.min(hit.y, hit.y + dy), w, h };
  };

  ctx.drag(
    e,
    (ev) => {
      to = ctx.pointOn(hit.pageIndex, ev) ?? to;
      shift = ev.shiftKey;
      ctx.draft(hit.pageIndex, current());
    },
    (cancelled) => {
      const mark = cancelled ? null : current();
      if (mark) ctx.commit(hit.pageIndex + 1, mark);
      else ctx.draft(hit.pageIndex, null);
    },
  );
}
