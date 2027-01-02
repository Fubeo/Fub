// Il fuoco nelle celle della Base: dov'era prima di un ridisegno, per
// rimetterlo sulla stessa cella con lo stesso cursore.
import { NOTE_COLUMN } from "./column-menu";

/// Il posto del fuoco nella tabella, per ritrovarlo dopo un ridisegno: la cella
/// (la nota e la colonna, e nel suo campo la scelta), il titolo di un gruppo,
/// «Nuova nota», o la griglia. Un fuoco fuori dalla tabella non ne ha.
type TextChoice = readonly [start: number, end: number, direction: "forward" | "backward" | "none"];
export type TableFocus = { readonly doc: string; readonly column: string; readonly choice?: TextChoice } | { readonly group: string } | "add" | "grid";

/// Il fuoco che la Base ridà a una cella: il cursore torna dov'era (`choice`), o
/// in fondo. Non si sceglie tutto come arrivando con Tab: la battuta dopo
/// cancellerebbe il valore.
export function refocus(control: HTMLElement, choice?: TextChoice): void {
  control.focus({ preventScroll: true });
  if (!(control instanceof HTMLInputElement) || control.type !== "text" || document.activeElement !== control) return;
  const end = control.value.length;
  control.setSelectionRange(...(choice ?? [end, end, "none"] as const));
}

/// Dove sta `target` nella tabella disegnata dentro `base`. Il fuoco nella
/// tabella di un'altra Base non è di questa: riprenderlo toglierebbe il campo a
/// chi ci scrive, e il testo a metà partirebbe come confermato.
export function tableFocusOf(base: HTMLElement, target: Element | null): TableFocus | null {
  if (target === null || !base.contains(target) || target.closest(".base-table-viewport") === null) return null;
  if (target.closest(".base-add-row-button")) return "add";
  const group = target.closest(".base-group-toggle")?.closest<HTMLElement>("tr[data-group]")?.dataset.group;
  if (group !== undefined) return { group };
  const cell = target.closest<HTMLTableCellElement>("tbody > tr[data-doc] > td[data-cell]");
  const doc = cell?.parentElement?.dataset.doc;
  if (cell === null || doc === undefined) return "grid";
  const column = cell.dataset.cell === "0" ? NOTE_COLUMN : cell.querySelector<HTMLElement>("[data-column]")?.dataset.column;
  if (column === undefined) return "grid";
  if (!(target instanceof HTMLInputElement) || target.type !== "text") return { doc, column };
  const end = target.value.length;
  return { doc, column, choice: [target.selectionStart ?? end, target.selectionEnd ?? end, target.selectionDirection ?? "none"] };
}

/// Il comando che sta a quel posto fra le righe disegnate ora, con le colonne
/// `columns` dopo quella della nota; `null` se non c'è più.
export function controlAt(rows: HTMLElement, wanted: Exclude<TableFocus, "grid">, columns: readonly string[]): HTMLElement | null {
  if (wanted === "add") return rows.querySelector<HTMLElement>(".base-add-row-button");
  if ("group" in wanted) return rows.querySelector<HTMLElement>(`tr[data-group="${CSS.escape(wanted.group)}"] .base-group-toggle`);
  const at = wanted.column === NOTE_COLUMN ? 0 : columns.indexOf(wanted.column) + 1;
  if (at === 0 && wanted.column !== NOTE_COLUMN) return null;
  const row = rows.querySelector(`tr[data-doc="${CSS.escape(wanted.doc)}"]`);
  return row?.querySelector<HTMLElement>(`td[data-cell="${at}"] :is(input, button)`) ?? null;
}
