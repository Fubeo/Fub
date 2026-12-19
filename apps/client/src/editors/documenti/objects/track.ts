// Un trascinamento col puntatore preso dalla carta: la mossa comincia oltre la soglia, Esc la annulla.
import { openLifetime } from "../../../ui/lifetime";
import type { DxPartContext } from "../context";
import { DRAG_PX } from "./handles";

export interface Track {
  /** Di quanto si è mosso, in punti; `events` sono anche i passi che il browser ha raccolto insieme. */
  move(dx: number, dy: number, events: readonly PointerEvent[]): void;
  /** Lasciato: `moved` se aveva passato la soglia. */
  end(moved: boolean): void;
  /** Annullato: Esc, il puntatore perso, la parte che si smonta. */
  cancel(): void;
}

/** Segue il gesto cominciato con `down`. Torna come annullarlo. */
export function track(ctx: DxPartContext, down: PointerEvent, to: Track, threshold = DRAG_PX): () => void {
  const stage = ctx.layers.stage;
  const root = stage.closest<HTMLElement>(".dx");
  const life = openLifetime();
  const u = ctx.pane.view().u;
  let moved = false;
  const finish = (how: () => void): void => {
    if (life.closed) return;
    life.close();
    how();
  };
  stage.setPointerCapture?.(down.pointerId);
  life.add(() => {
    root?.removeAttribute("data-drag");
    if (stage.hasPointerCapture?.(down.pointerId)) stage.releasePointerCapture(down.pointerId);
  });
  life.listen(stage, "pointermove", (event) => {
    if (event.pointerId !== down.pointerId) return;
    const dx = event.clientX - down.clientX;
    const dy = event.clientY - down.clientY;
    if (!moved && Math.hypot(dx, dy) < threshold) return;
    if (!moved) root?.setAttribute("data-drag", "");
    moved = true;
    const steps = event.getCoalescedEvents?.() ?? [];
    to.move(dx / u, dy / u, steps.length > 0 ? steps : [event]);
  });
  life.listen(stage, "pointerup", (event) => {
    if (event.pointerId === down.pointerId) finish(() => to.end(moved));
  });
  life.listen(stage, "pointercancel", (event) => {
    if (event.pointerId === down.pointerId) finish(() => to.cancel());
  });
  const cancel = (): void => finish(() => to.cancel());
  life.add(ctx.keys.push({ close: cancel }));
  ctx.signal.addEventListener("abort", cancel, { once: true });
  life.add(() => ctx.signal.removeEventListener("abort", cancel));
  return cancel;
}
