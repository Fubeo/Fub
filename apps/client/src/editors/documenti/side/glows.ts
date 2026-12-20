// I riquadri di un momento sopra il testo di una revisione (T29, da `dxFlash` e `dxResolve` del prototipo): il
// lampo su ciò che una sostituzione ha tolto, e il velo color carta su ciò che sta per andare via.
import { animate, motionLevel } from "../../../moto";
import type { DxPartContext } from "../context";
import type { DocRect } from "../engine/protocol";
import { boxStyle } from "../geometry";

const FLASH_MS = 900;
const VEIL_MS = 170;

function boxes(ctx: DxPartContext, rects: readonly DocRect[], cls: string): HTMLElement[] {
  const view = ctx.pane.view();
  const made = rects.map((rect) => {
    const i = document.createElement("i");
    i.className = `dx-r ${cls}`;
    i.setAttribute("aria-hidden", "true");
    i.style.cssText = boxStyle(view, rect);
    return i;
  });
  ctx.layers.content.append(...made);
  return made;
}

/** Con il moto ridotto non c'è né lampo né velo. */
export const glowing = (): boolean => motionLevel() !== "reduced";

/** Il lampo: si accende e sfuma da sé. */
export function flash(ctx: DxPartContext, rects: readonly DocRect[]): void {
  for (const el of boxes(ctx, rects, "dx-flash")) {
    void animate(el, { from: { opacity: 1 }, to: { opacity: 0 }, duration: FLASH_MS, easing: "ease-out", whenReduced: "none" }).finished.then(() => el.remove());
  }
}

/** Il velo copre il testo; si risolve quando è pieno, e chi l'ha chiesto lo toglie a documento cambiato. */
export async function veil(ctx: DxPartContext, rects: readonly DocRect[]): Promise<() => void> {
  const made = boxes(ctx, rects, "dx-veil");
  await Promise.all(made.map((el) => animate(el, { from: { opacity: 0 }, to: { opacity: 1 }, duration: VEIL_MS, whenReduced: "none" }).finished));
  for (const el of made) el.style.opacity = "1";
  return () => {
    for (const el of made) el.remove();
  };
}
