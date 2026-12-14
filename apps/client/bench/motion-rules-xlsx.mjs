// Le coreografie del moto del foglio (Excel), un file per area in `moto-xlsx/`: così due
// task che portano moto in aree diverse non toccano lo stesso file.
// `motion-rules.mjs` le concatena a quelle di `motion-choreographies.mjs`.
import * as vassoio from "./moto-xlsx/vassoio.mjs";
import * as pop from "./moto-xlsx/pop.mjs";
import * as formula from "./moto-xlsx/formula.mjs";
import * as piede from "./moto-xlsx/piede.mjs";
import * as griglia from "./moto-xlsx/griglia.mjs";
import * as modi from "./moto-xlsx/modi.mjs";
import * as miniatura from "./moto-xlsx/miniatura.mjs";

const AREE = [vassoio, pop, formula, piede, griglia, modi, miniatura];

/// Le coreografie di tutte le aree, nell'ordine delle aree.
export const CHOREOGRAPHIES = AREE.flatMap((a) => a.CHOREOGRAPHIES);
/// I file che muovono qualcosa senza coreografia, di tutte le aree.
export const UNCOVERED = AREE.flatMap((a) => a.UNCOVERED);
