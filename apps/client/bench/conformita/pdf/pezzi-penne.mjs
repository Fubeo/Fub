// La mappa del PDF, le penne (T20): i sei tipi in cima alla finestrella
// della penna, le penne salvate in fondo (`ink.css`, «il riquadro della
// penna»), e la gomma.
import { attende, daCoprire, pezzo } from "./comuni.mjs";

const V = "pdf-astuccio-pop";

export const PEZZI = attende("T20", [
  pezzo("penne.tipi", V, ".pdk-kinds", ["padding", "margin", "border"]),
  pezzo("penne.tipo", V, '.pdk-k:not([aria-pressed="true"])', ["width", "height", "border-radius", "color"]),
  pezzo("penne.tipo-scelto", V, '.pdk-k[aria-pressed="true"]', ["color", "background"]),
  pezzo("penne.tipo-colore", V, ".pdk-kd", ["width", "height", "right", "bottom", "border-radius", "box-shadow"]),
  pezzo("penne.salvate", V, ".pdk-saved", ["max-width", "padding", "margin", "border"]),
  pezzo("penne.aggiungi", V, ".pdk-add", ["box-shadow"]),
  pezzo("penne.campione", V, ".ink-sw", ["display", "overflow"]),
]);

export const DA_COPRIRE = [
  daCoprire("penne.gomma", '.pdv[data-tool="eraser"] .pdv-scroll', "il puntatore della gomma: nessuna vista sceglie la gomma"),
];

export const ANIMAZIONI = [];
