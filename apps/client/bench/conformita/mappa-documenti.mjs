// La mappa di conformità dell'editor dei documenti (T6 del piano
// `piano/cornice-office`): che cosa del simulatore del piano si confronta con
// l'app, area per area. Ogni area sta in `documenti/<area>.mjs` e porta i suoi
// pezzi e i suoi moti; ogni pezzo dice con `attende` il lavoro del piano che
// lo porta nell'app (T9, T11, T21, T23…T31, o `piano/cornice-pdf` per la pelle
// dello zoom e dell'astuccio). Un pezzo in attesa si estrae dal simulatore ma
// non si confronta: quel lavoro toglie il suo `attende` e lo fa diventare
// verde, in chiaro e in scuro.
//
// Comandi:
//   node bench/conformita/estrai.mjs documenti         → documenti.json
//   npm run bench:conformita -- --prototipo=documenti  (--attese: anche i pezzi in attesa)
//   node bench/conformita/animazioni.mjs --estrai documenti → documenti-animazioni.json
//   npm run bench:animazioni -- --prototipo=documenti
import * as ufficio from "./documenti/ufficio.mjs";
import * as moduli from "./documenti/moduli.mjs";
import * as pagina from "./documenti/pagina.mjs";
import * as schede from "./documenti/schede.mjs";
import * as immissione from "./documenti/immissione.mjs";
import * as stati from "./documenti/stati.mjs";
import * as oggetti from "./documenti/oggetti.mjs";
import * as barra from "./documenti/barra.mjs";
import * as viste from "./documenti/viste.mjs";
import * as pannelli from "./documenti/pannelli.mjs";
import * as inchiostro from "./documenti/inchiostro.mjs";
import * as correttore from "./documenti/correttore.mjs";

const AREE = [ufficio, moduli, pagina, schede, immissione, stati, oggetti, barra, viste, pannelli, inchiostro, correttore];

export { PROTOTIPO, STATI, TRADUZIONE, TRADUZIONI } from "./documenti/comuni.mjs";
export const VISTE = Object.assign({}, ...AREE.map((a) => a.VISTE));
export const PEZZI = AREE.flatMap((a) => a.PEZZI);
export const DA_COPRIRE = AREE.flatMap((a) => a.DA_COPRIRE ?? []);
export const ANIMAZIONI = AREE.flatMap((a) => a.ANIMAZIONI);
export const DA_COPRIRE_ANIMAZIONI = [];
