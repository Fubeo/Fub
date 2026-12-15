// La mappa del foglio, area «riquadri» (T46, scelta D4: sì): i riquadri
// «Foglio» della barra destra, con la formula della cella scelta
// (`.xl-sf`), le righe chiave-valore (`.xl-kv`) e quelle che portano a
// un'altra cella (`.xl-go`).
import { attende } from "./comuni.mjs";

export const PEZZI = attende("T46", [
  { id: "riquadri.formula", vista: "xl-riquadri", prototipo: ".xl-sf", app: ".xl-sf", proprieta: ["margin", "padding", "border-radius", "background", "box-shadow"] },
  { id: "riquadri.formula-testo", vista: "xl-riquadri", prototipo: ".xl-sf code", app: ".xl-sf code", proprieta: ["font", "color"] },
  { id: "riquadri.riga", vista: "xl-riquadri", prototipo: ".xl-kv", app: ".xl-kv", proprieta: ["height", "padding", "gap", "font"] },
  { id: "riquadri.vai", vista: "xl-riquadri", prototipo: ".tree-row.xl-go", app: ".tree-row.xl-go", proprieta: ["height", "padding", "cursor"] },
]);

export const ANIMAZIONI = [];
