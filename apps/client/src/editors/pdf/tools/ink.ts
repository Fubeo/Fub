// Strumenti penna ed evidenziatore sul PDF (T20).
// Usa `StrokeGuide` (Maiusc dritto, penna ferma -> forma, evidenziatore fermo -> linea) e scrive in `.fubann`.
import { ensureInkGrainVar } from "../../../ink/dom/grain";
import type { PenId } from "../../../ink/pens";
import { INK_MAX_SAMPLES } from "../../../ink/sample";
import { HOLD_MS, StrokeGuide } from "../../canvas/ink-shapes";
import { PDF_HAND } from "../hand";
import type { PdfPointHit, PdfToolContext } from "./context";
import { fromShape } from "./shapes";

export function down(ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit): void {
  if (!ctx.annotations || !ctx.annotations.store.writable()) return;
  const tool = PDF_HAND.tool;
  if (tool !== "pen" && tool !== "hi") return;

  const isHi = tool === "hi";
  const penId: PenId = isHi ? "highlighter" : PDF_HAND.penKind;
  const style = isHi ? PDF_HAND.style.hi : PDF_HAND.style.pen;
  if (penId === "pencil") ensureInkGrainVar();

  ctx.live.dataset.pen = penId;
  const pts: number[] = [hit.x, hit.y];
  let shiftHeld = e.shiftKey;
  const minDist = 0.7 / Math.max(0.25, ctx.state.zoom);

  const guide = new StrokeGuide({
    pointer: e.pointerType === "pen" ? "pen" : e.pointerType === "touch" ? "touch" : "mouse",
    tool: isHi ? "highlighter" : "pen",
    size: style.s,
    zoom: ctx.state.zoom || 1,
    ruler: null,
    continued: false,
    shift: () => shiftHeld,
    heldLine: isHi,
  });
  guide.add([{ x: hit.x, y: hit.y, p: e.pressure || 0.5, t: 0 }]);

  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  const resetHold = (): void => {
    if (holdTimer !== null) clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      holdTimer = null;
      guide.hold();
    }, HOLD_MS);
  };
  resetHold();

  ctx.drag(
    e,
    (ev) => {
      shiftHeld = ev.shiftKey;
      const next = ctx.pageAtEvent(ev);
      if (!next || next.pageIndex !== hit.pageIndex) return;
      if (pts.length / 2 >= INK_MAX_SAMPLES) return;
      const lx = pts[pts.length - 2]!;
      const ly = pts[pts.length - 1]!;
      if (Math.hypot(next.x - lx, next.y - ly) < minDist) return;
      pts.push(next.x, next.y);
      if (guide.add([{ x: next.x, y: next.y, p: ev.pressure || 0.5, t: ev.timeStamp }])) {
        resetHold();
      }
    },
    (cancelled) => {
      if (holdTimer !== null) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      delete ctx.live.dataset.pen;
      if (cancelled || !ctx.annotations || pts.length < 2) return;
      const page1Based = hit.pageIndex + 1;

      if (shiftHeld && pts.length >= 4) {
        const linePts = [pts[0]!, pts[1]!, pts[pts.length - 2]!, pts[pts.length - 1]!];
        void ctx.annotations.add(page1Based, {
          k: isHi ? "hi" : "pen",
          pen: penId,
          c: style.c,
          s: style.s,
          pts: linePts,
        });
        return;
      }

      const shaped = guide.shapeNow();
      if (shaped) {
        const draft =
          shaped.kind === "line"
            ? fromShape(
                { kind: "line", x: shaped.from[0], y: shaped.from[1], x2: shaped.to[0], y2: shaped.to[1] },
                penId,
                style,
              )
            : null;
        if (draft && !isHi) {
          void ctx.annotations.add(page1Based, draft);
          return;
        }
        if (shaped.kind === "line") {
          void ctx.annotations.add(page1Based, {
            k: isHi ? "hi" : "pen",
            pen: penId,
            c: style.c,
            s: style.s,
            pts: [shaped.from[0], shaped.from[1], shaped.to[0], shaped.to[1]],
          });
          return;
        }
      }

      void ctx.annotations.add(page1Based, {
        k: isHi ? "hi" : "pen",
        pen: penId,
        c: style.c,
        s: style.s,
        pts,
      });
    },
  );
}
