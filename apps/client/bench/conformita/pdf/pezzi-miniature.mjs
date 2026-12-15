// La mappa del PDF, le miniature (T9): la colonna a sinistra delle pagine,
// con la pagina corrente segnata.
import { attende, pezzo, sopra } from "./comuni.mjs";

const V = "pdf-miniature";
const FERMA = '.pdv-th:not([aria-current="true"])';

export const PEZZI = attende("T9", [
  pezzo("miniature.colonna", V, ".pdv-thumbs", ["width", "border"]),
  pezzo("miniature.voce", V, FERMA, ["gap", "padding", "font", "color"]),
  pezzo("miniature.immagine", V, `${FERMA} canvas`, ["border-radius", "background", "box-shadow"]),
  pezzo("miniature.immagine-sopra", V, `${FERMA} canvas`, ["box-shadow"], { gesto: sopra(FERMA) }),
  pezzo("miniature.immagine-corrente", V, '.pdv-th[aria-current="true"] canvas', ["box-shadow"]),
  pezzo("miniature.numero-corrente", V, '.pdv-th[aria-current="true"] span', ["color", "font"]),
]);

export const ANIMAZIONI = [];
