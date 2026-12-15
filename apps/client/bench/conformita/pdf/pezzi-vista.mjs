// La mappa del PDF, la vista (T5): il corpo, lo scorrimento, le pagine, la
// Modifica. Le regole di `PLAN-ui/src/pdf.css` sotto «le pagine» e la testa
// del file.
import { attende, daCoprire, pezzo } from "./comuni.mjs";

export const PEZZI = attende("T5", [
  pezzo("vista.corpo", "pdf-lettura", ".pdv-body", ["margin"]),
  pezzo("vista.scorrimento", "pdf-lettura", ".pdv-scroll", ["overflow-x", "overflow-y", "overflow-anchor", "scrollbar-width"]),
  pezzo("vista.pagina", "pdf-lettura", '.pdv-page[data-n="1"]', ["background", "border-radius", "box-shadow"]),
  pezzo("vista.modifica", "pdf-modifica", ".pdv-scroll", ["cursor", "touch-action"]),
]);

export const DA_COPRIRE = [
  daCoprire("vista.disegno", '.pdv-page[data-n="1"] canvas.pdv-base', "il disegno della pagina è un canvas: lo confrontano le foto del banco, non gli stili"),
  daCoprire("vista.attesa", ".pdv-state", "l'attesa e l'errore: nessuna vista tiene fermo il PDF prima che sia pronto o quando non si apre"),
];

export const ANIMAZIONI = [];
