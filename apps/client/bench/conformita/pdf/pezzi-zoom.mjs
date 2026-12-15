// La mappa del PDF, lo zoom (T7): il riquadro che apre il bottone della
// percentuale, con le tre figure, l'interruttore della carta e il cursore a
// tacche (`pdvZoomPop` del prototipo).
import { attende, entrata, pezzo, premi, sopra } from "./comuni.mjs";

const V = "pdf-zoom";

export const PEZZI = attende("T7", [
  pezzo("zoom.riquadro", V, ".pdv-zp", ["width", "padding", "gap", "border-radius", "background", "box-shadow", "color"]),
  pezzo("zoom.riga", V, ".pdv-zr", ["gap"]),
  pezzo("zoom.figura", V, ".pdv-zf", ["height", "border-radius"]),
  pezzo("zoom.figura-ferma", V, '.pdv-zf:not([aria-pressed="true"])', ["color", "background"]),
  pezzo("zoom.figura-sopra", V, '.pdv-zf:not([aria-pressed="true"])', ["color", "background"], { gesto: sopra('.pdv-zf:not([aria-pressed="true"])') }),
  pezzo("zoom.linea", V, ".pdv-zh", ["height", "margin", "background"]),
  pezzo("zoom.carta", V, ".pdv-zsys", ["min-height", "padding", "border-radius", "font", "color"]),
  pezzo("zoom.cursore", V, ".pdv-zk", ["height", "margin"]),
  pezzo("zoom.binario", V, ".pdv-zt::before", ["height", "top", "border-radius", "background"]),
  pezzo("zoom.tacca", V, ".pdv-zt i:not(.def)", ["width", "height", "border-radius", "background"]),
  pezzo("zoom.tacca-base", V, ".pdv-zt i.def", ["height", "background"]),
  pezzo("zoom.etichetta", V, ".pdv-zl:not([data-on])", ["min-width", "height", "padding", "border-radius", "font", "color", "opacity"]),
]);

export const ANIMAZIONI = attende("T7", [
  entrata({
    id: "zoom.apre",
    gesto: (page, r) => premi(page, `${r} .pdv-bar [data-pdv="zoom"]`),
    compare: ".pdv-zp",
    elementi: [["riquadro", ".pdv-zp"]],
  }),
]);
