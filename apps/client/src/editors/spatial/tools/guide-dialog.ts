// La finestra «Guide»: le guide del documento coi numeri, per chi non usa
// il puntatore e per chi vuole una posizione esatta. Una riga per guida, con
// la direzione, la posizione nell'unità del documento, il blocco e
// l'eliminazione; sotto, le guide nuove e «Elimina tutte le guide». Si
// scrive tutto insieme, con la conferma, in un passo di annulla solo.

import { type LengthUnit } from "../scene/rulers";

/// La sigla dell'unità, accanto al nome di un campo: niente per i pixel,
/// che sono le unità della scena.
export function unitSuffix(label: string, unit: LengthUnit): string {
  return unit === "px" ? label : `${label} (${unit})`;
}
