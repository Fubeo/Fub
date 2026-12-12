// I ruoli delle celle della scheda di foglio (il prototipo «Fub, la cornice
// nuova», `.scard .gr td.hd`, `.num`, `.tot`, `.fx`, `.err`): che cosa una
// cella è, detto con una classe che la pelle veste.
//
// Ogni ruolo viene da un dato che la finestra del foglio porta già
// (`GridBytesWindow`), mai da un'ipotesi sulla forma dei dati:
//
// - `cell-header` e `cell-total`: la prima e l'ultima riga di una tabella del
//   file (`GridTable`) che dichiara la riga d'intestazione o dei totali. Un
//   intervallo che non è una tabella non ha intestazione né totale: Fub non
//   inventa una riga d'intestazione.
// - `cell-above-total`: la riga sopra quella dei totali, il cui filo di sotto
//   lascia il posto a quello del totale. Lo dice la cella stessa: una regola
//   della pelle che guardasse la riga dopo (`:has(+ …)` davanti alla cella)
//   ripasserebbe lo stile di tutta la pagina a ogni elemento aggiunto.
// - `cell-number`: il valore è un numero (anche una data, che nel file è un
//   numero con il suo formato); non in una riga d'intestazione.
// - `cell-formula`: ciò che la cella contiene comincia con `=`.
// - `cell-error`: il valore è un errore (`#DIV/0!`, `#N/A`…).
//
// La formattazione scritta nel file resta più forte del ruolo: la pelle dà al
// ruolo solo ciò che il file non dice (`skin/live-cards.css`).

import type { GridBytesCell, GridTable } from "../../host/contract";
import { t } from "../../i18n/strings";
import type { GridPosition } from "./model";

export type CellRole = "header" | "total" | "above-total" | "number" | "formula" | "error";

/// I ruoli della cella in `at` (indici assoluti del foglio, come quelli delle
/// tabelle), nell'ordine in cui il prototipo scrive le sue classi.
export function cellRoles(cell: GridBytesCell | undefined, tables: readonly GridTable[], at: GridPosition): CellRole[] {
  const roles: CellRole[] = [];
  const table = tables.find((each) =>
    at.row >= each.row && at.row < each.row + each.rows && at.column >= each.column && at.column < each.column + each.columns);
  if (table?.header_row && at.row === table.row) roles.push("header");
  else if (table?.totals_row && at.row === table.row + table.rows - 1) roles.push("total");
  if (table?.totals_row && at.row === table.row + table.rows - 2) roles.push("above-total");
  if (!cell) return roles;
  if (cell.value.kind === "number" && roles[0] !== "header") roles.push("number");
  if (cell.input.startsWith("=")) roles.push("formula");
  if (cell.value.kind === "error") roles.push("error");
  return roles;
}

/// Scrive sulla cella disegnata i suoi ruoli e il segno del valore non
/// ricalcolato (`.stale`: Fub mostra quello salvato nel file).
export function markCell(element: HTMLElement, cell: GridBytesCell | undefined, tables: readonly GridTable[], at: GridPosition): void {
  for (const role of cellRoles(cell, tables, at)) element.classList.add(`cell-${role}`);
  if (cell?.stale) {
    element.classList.add("stale");
    element.title = t("grid.workbook.stale");
  }
}
