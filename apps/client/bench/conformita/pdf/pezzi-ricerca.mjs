// La mappa del PDF, la ricerca (T10): i segni sulle pagine, quello corrente,
// il conteggio e i passi nel vassoio.
import { LARGHI, attende, pezzo } from "./comuni.mjs";

const V = "pdf-ricerca";

export const PEZZI = attende("T10", [
  pezzo("ricerca.segni", V, ".pdv-marks", ["mix-blend-mode"]),
  pezzo("ricerca.segno", V, ".pdv-marks i:not(.on)", ["border-radius", "background"]),
  pezzo("ricerca.segno-corrente", V, ".pdv-marks i.on", ["background", "box-shadow"]),
  // Sotto i 600 px di vista il conteggio se ne va.
  pezzo("ricerca.conteggio", V, ".pdv-hits", ["font", "color"], { stati: LARGHI }),
  pezzo("ricerca.passo", V, ".pdv-fb", ["min-width", "padding"]),
]);

export const ANIMAZIONI = [];
