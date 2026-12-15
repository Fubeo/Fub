// La mappa di conformità del PDF (T1 del piano `piano/cornice-pdf`): che
// cosa del prototipo del piano (`PLAN-ui/pdf.html`, il PDF lungo nella
// cornice) si confronta con il lettore dell'app, area per area. Ogni area sta
// in `pdf/pezzi-<area>.mjs` e porta i suoi pezzi e i suoi moti; ogni pezzo
// dice con `attende` il task del piano che lo porta nell'app (T5…T11,
// T19…T23). Un pezzo in attesa si estrae dal prototipo ma non si confronta:
// il suo task toglie `attende` e lo fa diventare verde, in chiaro e in scuro.
// Le viste stanno in `pdf/viste.mjs`, il prototipo, gli stati e i gesti in
// `pdf/comuni.mjs`. Nessun file di `pdf/` comincia per `mappa-`.
//
// Il prototipo carica il suo motore e i PDF con `fetch`: la mappa dice
// `servi` e il banco lo serve da `http://fub.test/` (`servi.mjs`).
//
// Comandi:
//   node bench/conformita/estrai.mjs pdf                   → pdf.json
//   npm run bench:conformita -- --prototipo=pdf            (--attese: anche i pezzi in attesa)
//   node bench/conformita/animazioni.mjs --estrai pdf      → pdf-animazioni.json
//   npm run bench:animazioni -- --prototipo=pdf
import * as vista from "./pdf/pezzi-vista.mjs";
import * as vassoio from "./pdf/pezzi-vassoio.mjs";
import * as zoom from "./pdf/pezzi-zoom.mjs";
import * as carta from "./pdf/pezzi-carta.mjs";
import * as miniature from "./pdf/pezzi-miniature.mjs";
import * as ricerca from "./pdf/pezzi-ricerca.mjs";
import * as testo from "./pdf/pezzi-testo.mjs";
import * as astuccio from "./pdf/pezzi-astuccio.mjs";
import * as penne from "./pdf/pezzi-penne.mjs";
import * as forme from "./pdf/pezzi-forme.mjs";
import * as lazo from "./pdf/pezzi-lazo.mjs";
import * as foglietti from "./pdf/pezzi-foglietti.mjs";

const AREE = [vista, vassoio, zoom, carta, miniature, ricerca, testo, astuccio, penne, forme, lazo, foglietti];

export { PROTOTIPO, STATI, TRADUZIONE, TRADUZIONI } from "./pdf/comuni.mjs";
export { VISTE } from "./pdf/viste.mjs";
export const PEZZI = AREE.flatMap((a) => a.PEZZI);
export const DA_COPRIRE = AREE.flatMap((a) => a.DA_COPRIRE ?? []);
export const ANIMAZIONI = AREE.flatMap((a) => a.ANIMAZIONI);
export const DA_COPRIRE_ANIMAZIONI = [];
