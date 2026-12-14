// La mappa del foglio, area «piede» (T40): le linguette dei fogli e le somme
// della selezione, sotto la griglia. Nell'app sono classi nuove (T15) che il
// piede di T40 costruisce al posto di `.grid-sheets`.
import { A, LARGHI, X, apri, attende } from "./comuni.mjs";

export const PEZZI = attende("T40", [
  { id: "piede.barra", vista: "xl-piede", prototipo: `${X} .xl-foot`, app: `${A} .xl-foot`, proprieta: ["height", "padding", "gap", "box-shadow", "display", "align-items"] },
  { id: "piede.fogli", vista: "xl-piede", prototipo: `${X} .xl-sheets`, app: `${A} .xl-sheets`, proprieta: ["height", "gap"] },
  { id: "piede.ombra", vista: "xl-piede", prototipo: `${X} .xl-sthumb`, app: `${A} .xl-sthumb`, proprieta: ["height", "border-radius", "background", "box-shadow"] },
  { id: "piede.linguetta", vista: "xl-piede", prototipo: `${X} .xl-st[aria-selected="false"]`, app: `${A} .xl-st[aria-selected="false"]`, proprieta: ["height", "padding", "gap", "border-radius", "font", "color"] },
  { id: "piede.linguetta-scelta", vista: "xl-piede", prototipo: `${X} .xl-st[aria-selected="true"]`, app: `${A} .xl-st[aria-selected="true"]`, proprieta: ["color"] },
  { id: "piede.punto", vista: "xl-piede", prototipo: `${X} .xl-dot`, app: `${A} .xl-dot`, proprieta: ["width", "height", "border-radius", "box-shadow"] },
  { id: "piede.aggiungi", vista: "xl-piede", prototipo: `${X} .xl-foot .xl-add`, app: `${A} .xl-foot .xl-add`, proprieta: ["width", "height", "border-radius", "color"] },
  { id: "piede.somme", vista: "xl-griglia", prototipo: `${X} .xl-stats`, app: `${A} .xl-stats`, proprieta: ["gap", "padding", "font", "color"] },
  { id: "piede.somma-valore", vista: "xl-griglia", prototipo: `${X} .xl-stats b`, app: `${A} .xl-stats b`, proprieta: ["margin", "font", "color"] },
  // La barra di scorrimento orizzontale disegnata (domanda 8): con la scelta
  // approvata restano quelle del sistema, e T40 sposta il pezzo in
  // `DA_COPRIRE` col motivo.
  { id: "piede.scorrimento", vista: "xl-piede", prototipo: `${X} .xl-hbar`, app: `${A} .xl-hbar`, proprieta: ["height", "border-radius", "background"] },
]);

export const ANIMAZIONI = attende("T40", [
  {
    id: "piede.cambio-foglio",
    stati: LARGHI,
    prototipo: {
      prepara: (page) => apri(page),
      gesto: (page) => page.evaluate((s) => document.querySelector(s).click(), `${X} .xl-st[data-si="1"]`),
    },
    // Il piede dell'app segna le linguette con l'id del foglio
    // (`data-sheet-id`, `editors/grid/piede.ts`), non col posto: la seconda.
    app: { scena: "foglio-piede", gesto: (page) => page.click(`${A} .xl-st:nth-child(2 of .xl-st)`) },
    elementi: [{ id: "ombra", prototipo: `${X} .xl-sthumb`, app: `${A} .xl-sthumb`, proprieta: ["geometria", "opacity"] }],
  },
]);
