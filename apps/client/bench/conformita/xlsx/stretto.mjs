// La mappa del foglio, area «stretto» (T44): gli stessi pezzi del vassoio,
// della formula e del piede nella finestra stretta. A 700 px il foglio è più
// largo di 520 px, quindi le somme restano tutte: la regola `@container xlw
// (max-width: 520px)` si vede solo al telefono, che il simulatore non ha.
import { A, X, attende } from "./comuni.mjs";

export const PEZZI = attende("T44", [
  { id: "stretto.vassoio", vista: "xl-stretto", prototipo: `${X} .of-bar`, app: `${A} .grid-surface .of-bar`, proprieta: ["height", "padding", "gap"] },
  { id: "stretto.altro", vista: "xl-stretto", prototipo: `${X} .of-bar [data-more]`, app: `${A} .grid-surface .of-bar [data-more]`, proprieta: ["height", "min-width", "padding", "border-radius", "color"] },
  { id: "stretto.formula", vista: "xl-stretto", prototipo: `${X} .xl-fx`, app: `${A} .grid-formula-bar`, proprieta: ["height", "padding", "gap"] },
  { id: "stretto.piede", vista: "xl-stretto", prototipo: `${X} .xl-foot`, app: `${A} .xl-foot`, proprieta: ["height", "padding", "gap"] },
]);

/// Il telefono: la cornice del simulatore non ha una finestra da 390 px. La
/// scena dell'app `foglio-telefono` mostra questi pezzi, e T44 li guarda a
/// occhio finché il simulatore non ne ha una.
const TELEFONO = "il simulatore non ha una finestra da telefono: la scena `foglio-telefono` li mostra e T44 li guarda a occhio";

export const DA_COPRIRE = [
  { id: "stretto.telefono-vassoio", prototipo: null, app: `${A} .grid-surface .of-bar`, perche: TELEFONO },
  { id: "stretto.telefono-somme", prototipo: null, app: `${A} .xl-stats`, perche: `la regola \`@container xlw (max-width: 520px)\`, che lascia solo l'ultima somma: ${TELEFONO}` },
];

export const ANIMAZIONI = [];
