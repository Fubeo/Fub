// La mappa del PDF, la carta (T8): la carta di notte scelta con la luce del
// giorno, dove `--pdv-paper` e `--pdv-edge` li mette la vista.
import { attende, pezzo } from "./comuni.mjs";

export const PEZZI = attende("T8", [
  pezzo("carta.pagina-notte", "pdf-carta-notte", '.pdv[data-paper="notte"] .pdv-page[data-n="1"]', ["background", "box-shadow"]),
]);

export const ANIMAZIONI = [];
