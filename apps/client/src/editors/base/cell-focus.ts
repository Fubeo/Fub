// Il fuoco nelle celle della Base: dov'era prima di un ridisegno, per
// rimetterlo sulla stessa cella con lo stesso cursore.
import { NOTE_COLUMN } from "./column-menu";

/// Il posto del fuoco nella tabella, per ritrovarlo dopo un ridisegno: la cella
/// (la nota e la colonna, e nel suo campo la scelta) o la griglia. Un fuoco
/// fuori dalla tabella non ne ha.
type TextChoice = readonly [start: number, end: number, direction: "forward" | "backward" | "none"];
export type TableFocus = { readonly doc: string; readonly column: string; readonly choice?: TextChoice } | "grid";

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
  const cell = target.closest<HTMLTableCellElement>("tbody > tr[data-doc] > td[data-cell]");
  const doc = cell?.parentElement?.dataset.doc;
  if (cell === null || doc === undefined) return "grid";
  const column = cell.dataset.cell === "0" ? NOTE_COLUMN : cell.querySelector<HTMLElement>("[data-column]")?.dataset.column;
  if (column === undefined) return "grid";
  if (!(target instanceof HTMLInputElement) || target.type !== "text") return { doc, column };
  const end = target.value.length;
  return { doc, column, choice: [target.selectionStart ?? end, target.selectionEnd ?? end, target.selectionDirection ?? "none"] };
}
