// Le fasce di una pagina lunga. In Scrittura il documento è una pagina sola, alta
// quanto tutto il testo: chiederne la lista intera a ogni tasto costa quanto il
// documento. Il ponte dà allora la lista di una fascia (`PageDisplay.y`): tutte le
// voci che ci si vedono, intere e nell'ordine della pagina. Un tassello dentro la
// fascia si dipinge così come dalla lista intera, e uno che ne esce non si dipinge.

import type { PageDisplay } from "../engine/display";

/** Da dove a dove, in punti della pagina. */
export type Band = readonly [number, number];

/** Una pagina più alta si chiede a fasce, in punti. La più alta di Word è di 1584. */
export const LONG_PAGE_PT = 4000;

/** Vero se la lista ha tutto ciò che si vede in `span`, per la parte che sta nella pagina. */
export function covers(list: PageDisplay, span: Band): boolean {
  if (list.y === undefined) return true;
  return list.y[0] <= Math.max(0, span[0]) && list.y[1] >= Math.min(list.h, span[1]);
}

/**
 * La fascia di una pagina alta `height` che serve per dipingere `span`, con `room` punti di
 * margine: `need` è il meno che la lista deve avere, `ask` quello che si chiede quando non
 * l'ha. Scorrendo, la fascia nuova arriva così prima che la vecchia finisca. `ask` è `null`
 * per una pagina corta, che si chiede intera. In fondo può passare la pagina, che scrivendo
 * si allunga: la lista nuova ha già l'altezza nuova, le misure non ancora.
 */
export function bandFor(height: number, span: Band, room: number): { readonly need: Band; readonly ask: Band | null } {
  if (!(height > LONG_PAGE_PT)) return { need: [0, height], ask: null };
  const wide = (by: number): Band => [Math.max(0, Math.floor(span[0] - by)), Math.ceil(span[1] + by)];
  return { need: wide(room / 2), ask: wide(room) };
}
