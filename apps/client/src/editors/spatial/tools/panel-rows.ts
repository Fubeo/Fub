// L'altezza delle righe virtuali dei pannelli del disegno (Storia, ordine di
// lettura dell'Accessibilità): un modulo a sé perché `objects.ts`, che tiene
// `ROW_PX`, è al suo tetto di righe.

import { ROW_PX } from "./objects";

/// Quella delle righe della barra destra del prototipo (`.insp-stack
/// .tree-row`, 26 px) con un puntatore fine; il bersaglio da 44 px (`ROW_PX`)
/// col dito, o dove non si sa che puntatore c'è.
const FINE_ROW_PX = 26;

export function panelRowPx(): number {
  if (typeof globalThis.matchMedia !== "function") return ROW_PX;
  return globalThis.matchMedia("(pointer: fine)").matches && !globalThis.matchMedia("(pointer: coarse)").matches ? FINE_ROW_PX : ROW_PX;
}
