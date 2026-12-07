// Strumenti penna ed evidenziatore sul PDF (T20).
// Usa `StrokeGuide` (Maiusc dritto, penna ferma -> forma, evidenziatore fermo -> linea) e scrive in `.fubann`.
// Il tratto si vede mentre si tira (`ctx.draft`, come `pdkStroke` del simulatore): è lo stesso segno che
// resterà sulla pagina, aggiornato a ogni punto, e lascia il posto al segno vero quando è scritto.
import { ensureInkGrainVar } from "../../../ink/dom/grain";
import type { PenId } from "../../../ink/pens";
import { INK_MAX_SAMPLES } from "../../../ink/sample";
import { HOLD_MS, shapeOutline, StrokeGuide, type Recognized } from "../../canvas/ink-shapes";
import type { PdfMarkDraft } from "../annotations";
import { PDF_HAND } from "../hand";
import type { PdfPointHit, PdfToolContext } from "./context";

/// Un angolo sotto il quale un rettangolo o un'ellisse riconosciuti contano
/// come dritti, e diventano la voce del PDF che somiglia (`rect`, `ellipse`).
const FLAT_ANGLE = 0.02;

const round = (n: number): number => +n.toFixed(2);

/// La forma presa dalla penna ferma come voce del PDF (`pdkFromShape` del
/// simulatore): rettangolo, ellisse, linea e freccia restano tali; un
/// poligono, o una figura storta, diventa un tratto chiuso a larghezza fissa.
/// L'evidenziatore si raddrizza soltanto.
export function markOfShape(
  shape: Recognized,
  penId: PenId,
  style: { readonly c: string; readonly s: number },
  isHi: boolean,
): PdfMarkDraft {
  const c = style.c;
  if (isHi) {
    const outline = shapeOutline(shape, style.s);
    const from = outline.points[0]!;
    const to = outline.points[outline.points.length - 1]!;
    return { k: "hi", c, s: style.s, pts: [from[0], from[1], to[0], to[1]].map(round) };
  }
  const s = Math.min(6, Math.max(1, style.s));
  if (shape.kind === "line" || shape.kind === "arrow") {
    return { k: shape.kind, c, s, x: round(shape.from[0]), y: round(shape.from[1]), x2: round(shape.to[0]), y2: round(shape.to[1]) };
  }
  if (shape.kind === "rect" && Math.abs(shape.angle) < FLAT_ANGLE) {
    const [cx, cy] = shape.center;
    return { k: "rect", c, s, x: round(cx - shape.width / 2), y: round(cy - shape.height / 2), w: round(shape.width), h: round(shape.height) };
  }
  if (shape.kind === "ellipse" && Math.abs(shape.angle) < FLAT_ANGLE) {
    const [cx, cy] = shape.center;
    return { k: "ellipse", c, s, x: round(cx - shape.rx), y: round(cy - shape.ry), w: round(2 * shape.rx), h: round(2 * shape.ry) };
  }
  const outline = shapeOutline(shape, s, 48);
  const pts = outline.points.flatMap(([x, y]) => [round(x), round(y)]);
  if (outline.closed && outline.points.length > 0) pts.push(pts[0]!, pts[1]!);
  return { k: "pen", pen: penId, c, s, pts };
}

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

  /// Il segno com'è adesso: la forma presa, la linea dritta con Maiusc, o il tratto.
  const current = (): PdfMarkDraft => {
    const shaped = guide.shapeNow();
    if (shaped) return markOfShape(shaped, penId, style, isHi);
    const line = shiftHeld && pts.length >= 4 ? [pts[0]!, pts[1]!, pts[pts.length - 2]!, pts[pts.length - 1]!] : pts;
    return isHi ? { k: "hi", c: style.c, s: style.s, pts: [...line] } : { k: "pen", pen: penId, c: style.c, s: style.s, pts: [...line] };
  };
  const show = (): void => ctx.draft(hit.pageIndex, current());

  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  const resetHold = (): void => {
    if (holdTimer !== null) clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      holdTimer = null;
      if (guide.hold()) show();
    }, HOLD_MS);
  };
  resetHold();
  show();

  ctx.drag(
    e,
    (ev) => {
      const wasShift = shiftHeld;
      shiftHeld = ev.shiftKey;
      let changed = wasShift !== shiftHeld;
      const events = typeof ev.getCoalescedEvents === "function" ? ev.getCoalescedEvents() : [];
      for (const one of events.length > 0 ? events : [ev]) {
        const next = ctx.pageAtEvent(one);
        if (!next || next.pageIndex !== hit.pageIndex) continue;
        if (pts.length / 2 >= INK_MAX_SAMPLES) break;
        const lx = pts[pts.length - 2]!;
        const ly = pts[pts.length - 1]!;
        if (Math.hypot(next.x - lx, next.y - ly) < minDist) continue;
        pts.push(next.x, next.y);
        changed = true;
        if (guide.add([{ x: next.x, y: next.y, p: one.pressure || 0.5, t: one.timeStamp }])) resetHold();
      }
      if (changed) show();
    },
    (cancelled) => {
      if (holdTimer !== null) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      delete ctx.live.dataset.pen;
      if (cancelled || !ctx.annotations || pts.length < 2) {
        ctx.draft(hit.pageIndex, null);
        return;
      }
      ctx.commit(hit.pageIndex + 1, current());
    },
  );
}
