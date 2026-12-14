// Le coreografie del moto del documento (Word), un file per area in `moto-documenti/`: così due
// task che portano moto in aree diverse non toccano lo stesso file.
// `motion-rules.mjs` le concatena a quelle di `motion-choreographies.mjs`.
import * as ufficio from "./moto-documenti/ufficio.mjs";
import * as pagina from "./moto-documenti/pagina.mjs";
import * as schede from "./moto-documenti/schede.mjs";
import * as immissione from "./moto-documenti/immissione.mjs";
import * as stati from "./moto-documenti/stati.mjs";
import * as oggetti from "./moto-documenti/oggetti.mjs";
import * as barra from "./moto-documenti/barra.mjs";
import * as viste from "./moto-documenti/viste.mjs";
import * as pannelli from "./moto-documenti/pannelli.mjs";
import * as inchiostro from "./moto-documenti/inchiostro.mjs";

const AREE = [ufficio, pagina, schede, immissione, stati, oggetti, barra, viste, pannelli, inchiostro];

/// Le coreografie di tutte le aree, nell'ordine delle aree.
export const CHOREOGRAPHIES = AREE.flatMap((a) => a.CHOREOGRAPHIES);
/// I file che muovono qualcosa senza coreografia, di tutte le aree.
export const UNCOVERED = AREE.flatMap((a) => a.UNCOVERED);
