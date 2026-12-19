// La mappa del foglio, area «piede» (T40): le linguette dei fogli e le somme
// della selezione, sotto la griglia. Nell'app le costruisce `editors/grid/piede.ts`
// dentro `.grid-sheets`.
import { A, LARGHI, X, apri } from "./comuni.mjs";

export const PEZZI = [
  { id: "piede.barra", vista: "xl-piede", prototipo: `${X} .xl-foot`, app: `${A} .xl-foot`, proprieta: ["height", "padding", "gap", "box-shadow", "display", "align-items"] },
  { id: "piede.fogli", vista: "xl-piede", prototipo: `${X} .xl-sheets`, app: `${A} .xl-sheets`, proprieta: ["height", "gap"] },
  { id: "piede.ombra", vista: "xl-piede", prototipo: `${X} .xl-sthumb`, app: `${A} .xl-sthumb`, proprieta: ["height", "border-radius", "background", "box-shadow"] },
  { id: "piede.linguetta", vista: "xl-piede", prototipo: `${X} .xl-st[aria-selected="false"]`, app: `${A} .xl-st[aria-selected="false"]`, proprieta: ["height", "padding", "gap", "border-radius", "font", "color"] },
  { id: "piede.linguetta-scelta", vista: "xl-piede", prototipo: `${X} .xl-st[aria-selected="true"]`, app: `${A} .xl-st[aria-selected="true"]`, proprieta: ["color"] },
  { id: "piede.punto", vista: "xl-piede", prototipo: `${X} .xl-dot`, app: `${A} .xl-dot`, proprieta: ["width", "height", "border-radius", "box-shadow"] },
  { id: "piede.aggiungi", vista: "xl-piede", prototipo: `${X} .xl-foot .xl-add`, app: `${A} .xl-foot .xl-add`, proprieta: ["width", "height", "border-radius", "color"] },
  { id: "piede.somme", vista: "xl-griglia", prototipo: `${X} .xl-stats`, app: `${A} .xl-stats`, proprieta: ["gap", "padding", "font", "color"] },
  { id: "piede.somma-valore", vista: "xl-griglia", prototipo: `${X} .xl-stats b`, app: `${A} .xl-stats b`, proprieta: ["margin", "font", "color"] },
];

export const DA_COPRIRE = [
  {
    id: "piede.scorrimento",
    prototipo: `${X} .xl-hbar`,
    app: null,
    perche: "la barra di scorrimento orizzontale disegnata del simulatore: con la scelta approvata (domanda 8) la griglia tiene le barre del sistema",
  },
];

export const ANIMAZIONI = [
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
];
