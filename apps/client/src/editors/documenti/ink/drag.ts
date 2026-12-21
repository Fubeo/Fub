// Un gesto dell'inchiostro (`dxInkDrag` del prototipo): cattura il puntatore
// finché non lo si alza. Esc, il puntatore perso e lo smontaggio lo annullano.
// Non usa `objects/track.ts`: le parti non si importano fra loro.
import { openLifetime } from "../../../ui/lifetime";
import { DX_ATTR } from "../attrs";
import type { DxPartContext } from "../context";

export interface InkDrag {
  /** Un passo del puntatore: gli eventi uniti dal browser, o quello solo. */
  move(steps: readonly PointerEvent[], event: PointerEvent): void;
  /** Il gesto è finito: `cancel` se annullato. */
  end(cancel: boolean): void;
}

/** Segue `down` fino all'alzata; torna come annullarlo da fuori. */
export function dragInk(ctx: DxPartContext, down: PointerEvent, to: InkDrag, options: { readonly pan?: boolean } = {}): () => void {
  const { stage, root } = ctx.layers;
  const life = openLifetime();
  let done = false;
  const finish = (cancel: boolean): void => {
    if (done) return;
    done = true;
    life.close();
    to.end(cancel);
  };
  try {
    stage.setPointerCapture?.(down.pointerId);
  } catch {
    // Il puntatore non c'è già più: l'alzata non arriverà, Esc annulla.
  }
  // `pan`, non vuoto: lo spostamento degli oggetti (`objects/track.ts`) scrive `data-drag` vuoto e tiene la sua forma.
  if (options.pan) root.dataset[DX_ATTR.drag] = "pan";
  life.add(() => {
    if (options.pan) delete root.dataset[DX_ATTR.drag];
    if (stage.hasPointerCapture?.(down.pointerId)) stage.releasePointerCapture(down.pointerId);
  });
  life.listen(stage, "pointermove", (event: PointerEvent) => {
    if (event.pointerId !== down.pointerId) return;
    const steps = event.getCoalescedEvents?.() ?? [];
    to.move(steps.length > 0 ? steps : [event], event);
  });
  life.listen(stage, "pointerup", (event: PointerEvent) => {
    if (event.pointerId === down.pointerId) finish(false);
  });
  life.listen(stage, "pointercancel", (event: PointerEvent) => {
    if (event.pointerId === down.pointerId) finish(true);
  });
  const cancel = (): void => finish(true);
  life.add(ctx.keys.push({ close: cancel }));
  ctx.signal.addEventListener("abort", cancel, { once: true });
  life.add(() => ctx.signal.removeEventListener("abort", cancel));
  return cancel;
}

/** Il dito scorre la pagina invece di scrivere (`dxInkPan`). */
export function panInk(ctx: DxPartContext, down: PointerEvent): void {
  const scroller = ctx.pane.scroller;
  const left = scroller.scrollLeft;
  const top = scroller.scrollTop;
  dragInk(ctx, down, {
    move: (_steps, event) => {
      scroller.scrollLeft = left - (event.clientX - down.clientX);
      scroller.scrollTop = top - (event.clientY - down.clientY);
    },
    end: () => {},
  }, { pan: true });
}
