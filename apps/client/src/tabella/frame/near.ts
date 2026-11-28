// La cella più vicina al puntatore, per il trascinamento della maniglia di
// riempimento.
import type { Cell } from "../navigation";

/// Quanto fuori dalla tabella il trascinamento della maniglia trova ancora
/// la cella più vicina: la maniglia sporge di 5 px dall'angolo, e la barra
/// «Aggiungi una colonna» sta 4 px più in là, larga 15.
export const FILL_NEAR_PX = 24;

/// La cella di `cells` (righe di celle, nell'ordine della tabella) più vicina
/// al punto, se il punto sta sulla tabella o fuori di non più di `near`
/// pixel; `null` più lontano. La maniglia nasce sull'angolo della tabella, a
/// metà fuori: tirata in giù lungo il bordo, il puntatore passa sopra la
/// barra «Aggiungi una colonna» e non su una cella, ma il riempimento deve
/// seguirlo lo stesso (nel prototipo quel bordo è della cella).
export function cellNear(cells: readonly (readonly Element[])[], x: number, y: number, near = FILL_NEAR_PX): Cell | null {
  const lastRow = cells[cells.length - 1];
  const first = cells[0]?.[0];
  const last = lastRow?.[lastRow.length - 1];
  if (!first || !last) return null;
  const top = first.getBoundingClientRect();
  const bottom = last.getBoundingClientRect();
  if (x < top.left - near || x > bottom.right + near || y < top.top - near || y > bottom.bottom + near) return null;
  let row = cells.length - 1;
  for (let r = 0; r < cells.length - 1; r++) {
    if (y < cells[r]![0]!.getBoundingClientRect().bottom) {
      row = r;
      break;
    }
  }
  const line = cells[row]!;
  let column = line.length - 1;
  for (let c = 0; c < line.length - 1; c++) {
    if (x < line[c]!.getBoundingClientRect().right) {
      column = c;
      break;
    }
  }
  return { row, column };
}
