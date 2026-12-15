// La mappa del PDF, il vassoio (T6): la barra in cima, il numero della
// pagina, la ricerca, lo zoom, le miniature. Il vassoio è quello del grafo
// (`.gbar`, `.gb`, `.gfilter`); qui le regole `.pdv-*` di `pdf.css`.
import { LARGHI, attende, daCoprire, pezzo, sopra } from "./comuni.mjs";

export const PEZZI = attende("T6", [
  pezzo("vassoio.barra", "pdf-lettura", ".pdv-bar", ["height", "padding", "gap", "border-radius", "background", "box-shadow", "color"]),
  pezzo("vassoio.pagina", "pdf-lettura", ".pdv-pg", ["height", "padding", "gap", "color", "font-variant-numeric"]),
  pezzo("vassoio.pagina-campo", "pdf-lettura", ".pdv-pg input", ["width", "height", "padding", "border", "border-radius", "background", "color", "font", "text-align"]),
  pezzo("vassoio.pagina-campo-sopra", "pdf-lettura", ".pdv-pg input", ["background"], { gesto: sopra(".pdv-pg input") }),
  pezzo("vassoio.pagina-totale", "pdf-lettura", ".pdv-pg span", ["color", "font"]),
  pezzo("vassoio.cerca", "pdf-lettura", ".pdv-find", ["flex-grow", "flex-shrink", "flex-basis"]),
  pezzo("vassoio.zoom", "pdf-lettura", '.pdv-bar [data-pdv="zoom"]', ["min-width", "padding", "color", "font", "font-variant-numeric"]),
  pezzo("vassoio.miniature", "pdf-lettura", '.pdv-bar [data-pdv="thumbs"]', ["width", "height", "border-radius", "color", "background"]),
  // Sotto i 470 px di vista il separatore se ne va con i bottoni dello zoom.
  pezzo("vassoio.separatore", "pdf-lettura", ".pdv-bar .gsep", ["width", "height", "margin", "background"], { stati: LARGHI }),
]);

export const DA_COPRIRE = [
  daCoprire("vassoio.indicatore", ".pdv-hbar", "l'indicatore orizzontale c'è solo con la pagina più larga del foglio: nessuna vista la allarga"),
];

/// Il vassoio non entra con un moto: c'è dall'apertura.
export const ANIMAZIONI = [];
