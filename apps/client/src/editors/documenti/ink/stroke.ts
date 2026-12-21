// Il tratto a mano (`dxInkStroke` del prototipo): con la penna o
// l'evidenziatore in mano, il mouse e lo stilo scrivono e il dito scorre la
// pagina. Mentre si scrive il tratto si dipinge sul canvas vivo (`.dx-inkl`,
// grande quanto il corpo); alzando diventa un segno del documento
// (`draw.stroke`, un passo di Annulla) e il canvas si svuota. Il tratto resta
// sulla pagina dove è cominciato; Maiusc lo tiene dritto.
import type { DisplayInk } from "../engine/display";
import { DocWorkerCallError } from "../engine/client";
import { inkOutline } from "../paint/ink";
import { PDF_HAND } from "../../pdf/hand";
import { POINTER_PRIORITY, type Disposer, type DxPartContext } from "../context";
import { dragInk, panInk } from "./drag";
import type { InkEngineState } from "./engine-state";
import { inkTint } from "./strip";
import { docInkText } from "./strings";

/** I punti di un tratto, come il motore (`MAX_POINTS` di `freeform.rs`). */
export const INK_MAX_POINTS = 5000;
/** I tratti di una pagina (`MAX_INK_PER_PAGE`): l'errore del motore che lo dice lo nomina. */
export const INK_MAX_PER_PAGE = 2000;
/** La trasparenza con cui il motore scrive ogni penna (`freeform.rs`): il tratto vivo è già come resterà. */
const ALPHA = { pen: 1, pencil: 0.85, highlighter: 0.5 } as const;

export type InkPen = keyof typeof ALPHA;
export type Notify = (message: string, tone?: "info" | "guasto") => void;

/** La penna del motore per l'attrezzo in mano: lui conosce solo penna, matita ed evidenziatore. */
export function enginePen(tool: "pen" | "hi"): InkPen {
  if (tool === "hi") return "highlighter";
  return PDF_HAND.penKind === "pencil" ? "pencil" : "pen";
}

/** Il punto del puntatore sulla pagina `page`, in punti, tenuto dentro la pagina. */
export function pagePoint(ctx: DxPartContext, event: { clientX: number; clientY: number }, page: number): [number, number] {
  const view = ctx.pane.view();
  const box = ctx.layers.stage.getBoundingClientRect();
  const x = (event.clientX - box.left) / view.u;
  const y = (event.clientY - box.top) / view.u - (view.tops[page] ?? 0);
  const clamp = (v: number, max: number): number => Math.min(Math.max(v, 0), Math.max(max, 0));
  return [clamp(x, view.widths[page] ?? 0), clamp(y, view.heights[page] ?? 0)];
}

/** La pagina sotto il puntatore, se ci è dentro. */
export function pageUnder(ctx: DxPartContext, event: { clientX: number; clientY: number }): { page: number; x: number; y: number } | null {
  const view = ctx.pane.view();
  const box = ctx.layers.stage.getBoundingClientRect();
  const x = (event.clientX - box.left) / view.u;
  const y = (event.clientY - box.top) / view.u;
  for (let page = 0; page < view.tops.length; page++) {
    const top = view.tops[page] ?? 0;
    if (y >= top && y <= top + (view.heights[page] ?? 0) && x >= 0 && x <= (view.widths[page] ?? 0)) return { page, x, y: y - top };
  }
  return null;
}

/** Perché il tratto non si è scritto, in parole. */
export function strokeFailure(error: unknown): string {
  if (error instanceof DocWorkerCallError && error.code === "failed" && error.message.includes(String(INK_MAX_PER_PAGE))) return docInkText("pageFull");
  return docInkText("failed");
}

/** Accende di nuovo l'inchiostro nascosto prima di un segno nuovo, perché si veda (come il prototipo). */
export async function revealInk(ctx: DxPartContext, engine: InkEngineState, notify: Notify): Promise<void> {
  if (!engine.ink().hidden) return;
  await ctx.doc.cmd("review.hideInk", { value: false });
  notify(docInkText("shownAgain"));
  void engine.refresh();
}

export function mountStroke(ctx: DxPartContext, engine: InkEngineState, notify: Notify): Disposer {
  const { chrome, stage } = ctx.layers;
  const canvas = chrome.querySelector<HTMLCanvasElement>(".dx-inkl");

  const draw = (down: PointerEvent, tool: "pen" | "hi", page: number): void => {
    const pen = enginePen(tool);
    const style = tool === "hi" ? PDF_HAND.style.hi : PDF_HAND.style.pen;
    const color = style.c;
    const width = style.s;
    const shown = tool === "hi" ? color : inkTint(ctx.state.get(), color);
    const u = ctx.pane.view().u;
    const min = 0.7 / u;
    const points: [number, number][] = [pagePoint(ctx, down, page)];
    let straight = false;
    let frame = 0;
    const g = canvas?.getContext("2d") ?? null;
    if (canvas) canvas.dataset.pen = pen;

    const clear = (): void => {
      if (!canvas || !g) return;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
    };
    const paint = (): void => {
      frame = 0;
      if (!canvas || !g) return;
      const k = Math.max(1, globalThis.devicePixelRatio || 1);
      const w = Math.round(canvas.clientWidth * k);
      const h = Math.round(canvas.clientHeight * k);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      clear();
      // Dove sta la pagina nel canvas, coi decimali (`dxInkFrame`): cambia se si scorre a metà tratto.
      const s = stage.getBoundingClientRect();
      const b = canvas.getBoundingClientRect();
      const view = ctx.pane.view();
      const ox = s.left - b.left - canvas.clientLeft;
      const oy = s.top - b.top - canvas.clientTop + (view.tops[page] ?? 0) * view.u;
      g.setTransform(view.u * k, 0, 0, view.u * k, ox * k, oy * k);
      const item: DisplayInk = { k: "i", p: points, w: width, c: shown, a: ALPHA[pen] };
      const d = inkOutline(item);
      if (d === "") return;
      g.globalAlpha = item.a;
      g.fillStyle = shown;
      if (pen === "highlighter") g.globalCompositeOperation = "multiply";
      g.fill(new Path2D(d));
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = 1;
    };
    const schedule = (): void => {
      if (frame === 0) frame = requestAnimationFrame(paint);
    };
    const stop = (): void => {
      if (frame !== 0) cancelAnimationFrame(frame);
      frame = 0;
      clear();
      if (canvas) delete canvas.dataset.pen;
    };

    paint();
    dragInk(ctx, down, {
      move(steps, event) {
        straight = event.shiftKey;
        if (straight) {
          points.splice(1, points.length - 1, pagePoint(ctx, event, page));
          schedule();
          return;
        }
        for (const step of steps) {
          if (points.length >= INK_MAX_POINTS) break;
          const p = pagePoint(ctx, step, page);
          const last = points[points.length - 1]!;
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) < min) continue;
          points.push(p);
        }
        schedule();
      },
      end(cancel) {
        if (cancel) {
          stop();
          return;
        }
        const params = { page, points, tool: pen, color: color.replace(/^#/, ""), width };
        // Il canvas vivo si svuota quando la pagina col tratto nuovo è dipinta, non prima: il tratto non
        // lampeggia. La lista chiesta qui arriva dopo quella che la superficie chiede per il cambio
        // (il worker risponde in fila), e il fotogramma dopo il suo.
        void revealInk(ctx, engine, notify)
          .then(() => ctx.doc.cmd("draw.stroke", params))
          .then(async () => {
            await ctx.doc.display(page).catch(() => null);
            await new Promise<void>((done) => {
              frame = requestAnimationFrame(() => {
                frame = 0;
                done();
              });
            });
          })
          .catch((error: unknown) => notify(strokeFailure(error), "guasto"))
          .finally(stop);
      },
    });
  };

  return ctx.pointer.claim(POINTER_PRIORITY.ink, (event) => {
    const tool = ctx.state.get().tool;
    if (tool !== "pen" && tool !== "hi") return false;
    if (event.button !== 0 || !event.isPrimary) return false;
    const state = ctx.state.get();
    if (state.readonly || state.broken || state.mode === "lettura") return false;
    if (event.pointerType === "touch") {
      panInk(ctx, event);
      return true;
    }
    ctx.pane.scroller.focus({ preventScroll: true });
    const at = pageUnder(ctx, event);
    // Fuori dalle pagine il tratto non comincia, ma il gesto resta dell'inchiostro: niente testo scelto per sbaglio.
    if (at !== null) draw(event, tool, at.page);
    return true;
  });
}
