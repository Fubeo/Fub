// Le righe sotto un widget che cambia altezza (un diagramma ridisegnato, una
// tabella che cresce o cala) scivolano al posto nuovo invece di saltare: il
// `flip()` del prototipo della cornice (PLAN-ui/editor.html, righe 2913-2917),
// 260 ms con `cubic-bezier(.2,.8,.2,1)`; col moto ridotto niente.

import { animate } from "../../../../moto";

/// La corsa delle righe sotto (ms) e la sua curva.
export const SLIDE_BELOW_MS = 260;
export const SLIDE_BELOW_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";
/// Le righe che scivolano al più, e quanto oltre la vista (px): quelle più
/// giù non si vedono, e animarle costerebbe col documento.
const SLIDE_MAX = 60;
const SLIDE_MARGIN = 200;

/// Le righe dopo `root` scendono (o salgono) di `delta` px: partono da dove
/// erano e arrivano al loro posto. Soltanto quelle in vista.
export function slideBelow(root: HTMLElement, delta: number): void {
  if (Math.abs(delta) < 1 || !root.isConnected) return;
  const limit = (root.ownerDocument.defaultView?.innerHeight ?? 0) + SLIDE_MARGIN;
  let count = 0;
  for (let line = root.nextElementSibling; line instanceof HTMLElement && count < SLIDE_MAX; line = line.nextElementSibling, count++) {
    if (line.getBoundingClientRect().top > limit) break;
    animate(line, { from: { y: -delta }, duration: SLIDE_BELOW_MS, easing: SLIDE_BELOW_EASING, whenReduced: "none" });
  }
}
