// Strumenti forme (rettangolo, ellisse, linea, freccia) per il PDF (T21).
import type { PenId } from "../../../ink/pens";
import type { PdfMarkDraft } from "../annotations";
import { PDF_HAND } from "../hand";
import type { PdfPointHit, PdfToolContext } from "./context";

export interface RecognizedShape {
  readonly kind: "rect" | "ellipse" | "line" | "arrow";
  readonly x: number;
  readonly y: number;
  readonly w?: number;
  readonly h?: number;
  readonly x2?: number;
  readonly y2?: number;
}

/// Converte una forma riconosciuta (da penna ferma o lazo) in una bozza di `PdfMark`.
export function fromShape(
  shape: unknown,
  _pen: PenId,
  style: { readonly c: string; readonly s: number },
): PdfMarkDraft | null {
  if (!shape || typeof shape !== "object") return null;
  const s = shape as Partial<RecognizedShape>;
  if (s.kind === "rect" || s.kind === "ellipse") {
    if (typeof s.x !== "number" || typeof s.y !== "number" || typeof s.w !== "number" || typeof s.h !== "number") {
      return null;
    }
    return { k: s.kind, c: style.c, s: style.s, x: s.x, y: s.y, w: Math.abs(s.w), h: Math.abs(s.h) };
  }
  if (s.kind === "line" || s.kind === "arrow") {
    if (typeof s.x !== "number" || typeof s.y !== "number" || typeof s.x2 !== "number" || typeof s.y2 !== "number") {
      return null;
    }
    return { k: s.kind, c: style.c, s: style.s, x: s.x, y: s.y, x2: s.x2, y2: s.y2 };
  }
  return null;
}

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

  ctx.drag(
    e,
    (ev) => {
      const next = ctx.pageAtEvent(ev);
      if (!next || next.pageIndex !== hit.pageIndex) return;
      x1 = next.x;
      y1 = next.y;
      shift = ev.shiftKey;
    },
    (cancelled) => {
      if (cancelled || !ctx.annotations) return;
      let dx = x1 - x0;
      let dy = y1 - y0;
      if (Math.hypot(dx, dy) < 2) return;
      const page1Based = hit.pageIndex + 1;
      if (kind === "line" || kind === "arrow") {
        if (shift) [dx, dy] = snapAngle(dx, dy);
        void ctx.annotations.add(page1Based, {
          k: kind,
          c: style.c,
          s: style.s,
          x: x0,
          y: y0,
          x2: x0 + dx,
          y2: y0 + dy,
        });
      } else {
        if (shift) {
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          dx = Math.sign(dx || 1) * side;
          dy = Math.sign(dy || 1) * side;
        }
        void ctx.annotations.add(page1Based, {
          k: kind,
          c: style.c,
          s: style.s,
          x: Math.min(x0, x0 + dx),
          y: Math.min(y0, y0 + dy),
          w: Math.abs(dx),
          h: Math.abs(dy),
        });
      }
    },
  );
}
