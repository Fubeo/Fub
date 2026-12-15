// La mappa del PDF, il lazo (T22): il riquadro dei segni presi e la
// barretta sopra di esso (`ink.css`, «la barretta del lazo»).
import { attende, pezzo } from "./comuni.mjs";

const V = "pdf-lazo";

export const PEZZI = attende("T22", [
  pezzo("lazo.barretta", V, ".ink-sel", ["gap", "padding", "border-radius", "background", "box-shadow", "color"]),
  pezzo("lazo.conteggio", V, ".ink-sel-n", ["padding", "font", "color"]),
  pezzo("lazo.separatore", V, ".ink-sel-sep", ["width", "height", "margin", "background"]),
  pezzo("lazo.bottone", V, ".ink-sel-b", ["width", "height", "border-radius", "color"]),
  pezzo("lazo.riquadro", V, ".pdk-lsel", ["fill", "stroke", "stroke-width", "stroke-dasharray"]),
]);

export const ANIMAZIONI = [];
