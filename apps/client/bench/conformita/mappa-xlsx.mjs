// La mappa di conformità del foglio di calcolo (T34 del piano
// `piano/cornice-office`): che cosa del simulatore del piano si confronta con
// l'app, area per area. Ogni area sta in `xlsx/<area>.mjs` e porta i suoi
// pezzi e i suoi moti; ogni pezzo dice con `attende` il lavoro del piano che
// lo porta nell'app (T36…T48, o `piano/cornice-pdf` per la pelle dello
// zoom). Un pezzo in attesa si estrae dal simulatore ma non si confronta:
// quel lavoro toglie il suo `attende` e lo fa diventare verde, in chiaro e in
// scuro. Le viste stanno in `xlsx/viste.mjs`.
//
// Comandi:
//   node bench/conformita/estrai.mjs xlsx            → xlsx.json
//   npm run bench:conformita -- --prototipo=xlsx     (--attese: anche i pezzi in attesa)
//   node bench/conformita/animazioni.mjs --estrai xlsx → xlsx-animazioni.json
//   npm run bench:animazioni -- --prototipo=xlsx
import * as vassoio from "./xlsx/vassoio.mjs";
import * as riquadriPop from "./xlsx/riquadri-pop.mjs";
import * as menu from "./xlsx/menu.mjs";
import * as formula from "./xlsx/formula.mjs";
import * as piede from "./xlsx/piede.mjs";
import * as griglia from "./xlsx/griglia.mjs";
import * as modi from "./xlsx/modi.mjs";
import * as stretto from "./xlsx/stretto.mjs";
import * as miniatura from "./xlsx/miniatura.mjs";
import * as riquadri from "./xlsx/riquadri.mjs";

const AREE = [vassoio, riquadriPop, menu, formula, piede, griglia, modi, stretto, miniatura, riquadri];

export { PROTOTIPO, STATI, TRADUZIONE, TRADUZIONI } from "./xlsx/comuni.mjs";
export { VISTE } from "./xlsx/viste.mjs";
export const PEZZI = AREE.flatMap((a) => a.PEZZI);
export const DA_COPRIRE = AREE.flatMap((a) => a.DA_COPRIRE ?? []);
export const ANIMAZIONI = AREE.flatMap((a) => a.ANIMAZIONI);
export const DA_COPRIRE_ANIMAZIONI = [];
