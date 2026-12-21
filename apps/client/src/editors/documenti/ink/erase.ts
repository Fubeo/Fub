// La gomma (`dxInkErase` del prototipo): toglie i tratti interi che tocca,
// mentre la si trascina. Tutti i tratti di un gesto sono un passo solo di
// Annulla; Esc annulla il gesto e rimette quelli già tolti. Il prototipo li
// attenua e li toglie alzando: il motore non dice quali tratti stanno sotto
// un punto senza toglierli, così qui si tolgono subito.
import { POINTER_PRIORITY, type Disposer, type DxPartContext } from "../context";
import { dragInk, panInk } from "./drag";
import { pagePoint, pageUnder, type Notify } from "./stroke";
import { docInkText } from "./strings";

/** Ogni quanto si chiede al motore mentre la gomma corre, in pixel dello schermo. */
const STEP_PX = 4;

/** «Nessun tratto lì» è la risposta di un punto vuoto, non un guasto (`erase` di `draw.rs`). */
function missed(error: unknown): boolean {
  return error instanceof Error && "code" in error && (error as { code: unknown }).code === "failed";
}

export function mountErase(ctx: DxPartContext, notify: Notify): Disposer {
  const rub = (down: PointerEvent, page: number): void => {
    let erased = 0;
    let broken = false;
    let queue: Promise<void> = Promise.resolve();
    let last: { x: number; y: number } | null = null;
    const at = (event: { clientX: number; clientY: number }): void => {
      if (last && Math.hypot(event.clientX - last.x, event.clientY - last.y) < STEP_PX) return;
      last = { x: event.clientX, y: event.clientY };
      const [x, y] = pagePoint(ctx, event, page);
      queue = queue.then(async () => {
        if (broken) return;
        try {
          await ctx.doc.cmd("draw.erase", { page, x, y }, erased > 0 ? { join: true } : {});
          erased++;
        } catch (error) {
          if (missed(error)) return;
          broken = true;
          notify(docInkText("failed"), "guasto");
        }
      });
    };
    at(down);
    dragInk(ctx, down, {
      move(steps) {
        for (const step of steps) at(step);
      },
      end(cancel) {
        if (!cancel) return;
        queue = queue.then(async () => {
          if (erased > 0) await ctx.doc.undo(-1).catch(() => {});
        });
      },
    });
  };

  return ctx.pointer.claim(POINTER_PRIORITY.ink, (event) => {
    const state = ctx.state.get();
    if (state.tool !== "eraser" || event.button !== 0 || !event.isPrimary) return false;
    if (state.readonly || state.broken || state.mode === "lettura") return false;
    if (event.pointerType === "touch") {
      panInk(ctx, event);
      return true;
    }
    ctx.pane.scroller.focus({ preventScroll: true });
    const under = pageUnder(ctx, event);
    if (under !== null) rub(event, under.page);
    return true;
  });
}
