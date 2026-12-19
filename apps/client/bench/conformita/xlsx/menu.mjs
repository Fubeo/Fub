// La mappa del foglio, area «menu» (T38): il menu del tasto destro su una
// cella (`xlCtx`). Il menu è quello della cornice (`.context-menu`), nell'app
// e nel simulatore: si confrontano il riquadro e una voce.
const M = ".context-menu";

export const PEZZI = [
  { id: "menu.riquadro", vista: "xl-menu", prototipo: M, app: M, proprieta: ["min-width", "padding", "border-radius", "background", "box-shadow"] },
  { id: "menu.voce", vista: "xl-menu", prototipo: `${M} [role="menuitem"]`, app: `${M} .menu-items > button.kit-row`, proprieta: ["height", "padding", "gap", "border-radius", "font", "color"] },
];

/// La mini-barra del foglio: il simulatore del foglio non la ha (domanda 6),
/// e si veste come quella del documento (`documenti/barra.mjs`).
export const DA_COPRIRE = [
  { id: "menu.mini-barra", prototipo: null, app: ".of-mini", perche: "il simulatore del foglio non ha la mini-barra: si veste come quella del documento, che la sua mappa confronta" },
];

export const ANIMAZIONI = [];
