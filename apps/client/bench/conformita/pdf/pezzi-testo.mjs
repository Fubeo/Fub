// La mappa del PDF, il testo (T11): lo strato trasparente che si seleziona
// sopra la pagina, e il fondo che tiene ferma la selezione (`pdvSelWatch`).
import { attende, pezzo } from "./comuni.mjs";

const PAGINA = '.pdv-page[data-n="1"]';

export const PEZZI = attende("T11", [
  pezzo("testo.strato", "pdf-lettura", `${PAGINA} .pdv-text`, ["line-height", "color", "cursor", "user-select"]),
  pezzo("testo.pezzo", "pdf-lettura", `${PAGINA} .pdv-text span`, ["white-space", "transform-origin", "z-index"]),
  pezzo("testo.fondo", "pdf-lettura", `${PAGINA} .pdv-eoc`, ["z-index", "cursor", "user-select"]),
  pezzo("testo.fondo-scelta", "pdf-testo", `${PAGINA} .pdv-text[data-sel] .pdv-eoc`, ["top"]),
]);

export const ANIMAZIONI = [];
