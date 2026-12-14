// La mappa del foglio, area «modi» (T42): la Visualizzazione. La radice del
// foglio porta `data-mode` (nell'app la `.grid-surface`, T15), il vassoio
// tace con la sua riga `.of-say` e la formula si legge smorzata.
import { A, X, attende } from "./comuni.mjs";

export const PEZZI = attende("T42", [
  { id: "modi.vassoio-quieto", vista: "xl-visualizzazione", prototipo: `${X} .of-bar[data-quiet] > .of-say`, app: `${A} .grid-surface .of-bar[data-quiet] > .of-say`, proprieta: ["gap", "padding", "font", "color", "display", "align-items"] },
  { id: "modi.formula", vista: "xl-visualizzazione", prototipo: `${X}[data-mode="visualizzazione"] .xl-fin`, app: `${A} .grid-surface[data-mode="visualizzazione"] .grid-formula-editor .cm-content`, proprieta: ["color"] },
  { id: "modi.cursore", vista: "xl-visualizzazione", prototipo: `${X}[data-mode="visualizzazione"] .xl-scroll`, app: `${A} .grid-surface[data-mode="visualizzazione"] .grid-viewport`, proprieta: ["cursor"] },
]);

export const ANIMAZIONI = [];
