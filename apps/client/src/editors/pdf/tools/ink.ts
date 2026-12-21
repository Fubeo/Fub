// Strumenti penna ed evidenziatore sul PDF (T20).
// Usa `StrokeGuide` (Maiusc dritto, penna ferma -> forma, evidenziatore fermo -> linea) e scrive in `.fubann`.
// Il tratto si vede mentre si tira (`ctx.draft`, come `pdkStroke` del simulatore): è lo stesso segno che
// resterà sulla pagina, aggiornato a ogni punto, e lascia il posto al segno vero quando è scritto.
import { ensureInkGrainVar } from "../../../ink/dom/grain";
import type { PenId } from "../../../ink/pens";
import { pointerTypeOf } from "../../../ink/input/pointer";
import { penAngles, reportsTilt } from "../../../ink/input/tilt";
import { INK_MAX_SAMPLES, type InkSample, type InkTilt } from "../../../ink/sample";
import { HOLD_MS, shapeOutline, StrokeGuide, type Recognized } from "../../canvas/ink-shapes";
import { isLinePen, type PdfMarkDraft } from "../annotations";
import { PDF_HAND } from "../hand";
import { coalesced, type PdfPointHit, type PdfToolContext } from "./context";

/// Un angolo sotto il quale un rettangolo o un'ellisse riconosciuti contano
/// come dritti, e diventano la voce del PDF che somiglia (`rect`, `ellipse`).
const FLAT_ANGLE = 0.02;

const round = (n: number): number => +n.toFixed(2);

/// La forma presa dalla penna ferma come voce del PDF (`pdkFromShape` del
/// simulatore): rettangolo, ellisse, linea e freccia restano tali; un
/// poligono, o una figura storta, diventa un tratto chiuso a larghezza fissa.
/// L'evidenziatore si raddrizza soltanto. Il tratto chiuso si scrive con una
/// penna dal segno uniforme: le altre lo farebbero grosso e sottile a caso.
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
  return { k: "pen", pen: isLinePen(penId) ? penId : "ballpoint", c, s, pts };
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
  const pointer = pointerTypeOf(e.pointerType);
  // La pressione e l'inclinazione sono del tratto intero: ci sono dal primo
  // punto o non ci sono. Un mouse non ne ha, e il pennello le simula.
  const pressure = pointer === "pen";
  const tilt = pressure && reportsTilt(e);
  let angles: InkTilt = (tilt ? penAngles(e) : null) ?? {};
  const sampleOf = (p: PdfPointHit, one: PointerEvent, last: number): InkSample => {
    angles = (tilt ? penAngles(one) : null) ?? angles;
    return {
      x: p.x,
      y: p.y,
      ...(pressure ? { p: one.pressure } : {}),
      t: Math.max(last, Math.round(one.timeStamp - e.timeStamp) || 0),
      ...angles,
    };
  };
  const samples: InkSample[] = [sampleOf(hit, e, 0)];
  let shiftHeld = e.shiftKey;
  const minDist = 0.7 / hit.zp;

  const guide = new StrokeGuide({
    pointer,
    tool: isHi ? "highlighter" : "pen",
    size: style.s,
    zoom: hit.zp,
    ruler: null,
    continued: false,
    shift: () => shiftHeld,
    heldLine: isHi,
  });
  guide.add([samples[0]!]);

  /// Il segno com'è adesso: la forma presa, la linea dritta con Maiusc, o il tratto.
  const current = (): PdfMarkDraft => {
    const shaped = guide.shapeNow();
    if (shaped) return markOfShape(shaped, penId, style, isHi);
    const line = shiftHeld && samples.length >= 2 ? [samples[0]!, samples[samples.length - 1]!] : [...samples];
    const stroke = { c: style.c, s: style.s, pts: line.flatMap(({ x, y }) => [x, y]), samples: line };
    return isHi ? { k: "hi", ...stroke } : { k: "pen", pen: penId, ...stroke };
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
      let changed = shiftHeld !== ev.shiftKey;
      shiftHeld = ev.shiftKey;
      for (const one of coalesced(ev)) {
        const next = ctx.pointOn(hit.pageIndex, one);
        if (!next) continue;
        if (samples.length >= INK_MAX_SAMPLES) break;
        const last = samples[samples.length - 1]!;
        if (Math.hypot(next.x - last.x, next.y - last.y) < minDist) continue;
        const sample = sampleOf(next, one, last.t);
        samples.push(sample);
        changed = true;
        if (guide.add([sample])) resetHold();
      }
      if (changed) show();
    },
    (cancelled) => {
      if (holdTimer !== null) clearTimeout(holdTimer);
      holdTimer = null;
      delete ctx.live.dataset.pen;
      if (cancelled) ctx.draft(hit.pageIndex, null);
      else ctx.commit(hit.pageIndex + 1, current());
    },
  );
}
