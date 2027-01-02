// I pezzi piccoli della cornice della Tabella (`frame.ts`): il bersaglio di
// una cella, il blocco vuoto, il riquadro sopra le celle e il nome delle
// colonne. Regole pure, o un elemento senza ascoltatori.

import type { TableBlock } from "../adapter";
import type { TableTarget } from "../commands";
import type { Range } from "../navigation";

/// La selezione di una cella sola.
export const one = (row: number, column: number): TableTarget => ({ anchor: { row, column }, focus: { row, column } });

/// Un blocco di celle vuote grande come `range`.
export function blank(range: Range): TableBlock {
  return {
    row: range.r0,
    column: range.c0,
    rows: Array.from({ length: range.r1 - range.r0 + 1 }, () => Array.from({ length: range.c1 - range.c0 + 1 }, () => "")),
  };
}

/// Un riquadro sopra le celle, nascosto finché non lo si posa.
export function overlay(className: string): HTMLElement {
  const element = document.createElement("div");
  element.className = className;
  element.setAttribute("aria-hidden", "true");
  element.hidden = true;
  return element;
}

/// Se la cella `row`, `column` sta in `range`.
export function inside(range: Range, row: number, column: number): boolean {
  return row >= range.r0 && row <= range.r1 && column >= range.c0 && column <= range.c1;
}

/// Il nome di una colonna come nei fogli di calcolo: A … Z, AA, AB, …
export function columnName(index: number): string {
  let name = "";
  let n = index + 1;
  while (n > 0) {
    const rest = (n - 1) % 26;
    name = String.fromCharCode(65 + rest) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

/// Il testo che si legge in una cella, per la copia: gli a capo restano, una
/// formula è la sua scrittura (`$x^2$`: la resa la ripete per i lettori di
/// schermo) e un'immagine il suo testo alternativo. Senza cella vale `written`.
export function shownText(cell: HTMLElement | undefined, written: string): string {
  if (!cell) return written;
  const copy = cell.cloneNode(true) as HTMLElement;
  for (const formula of copy.querySelectorAll<HTMLElement>("[data-tex]")) formula.replaceWith(`$${formula.dataset.tex}$`);
  for (const line of copy.querySelectorAll("br")) line.replaceWith("\n");
  for (const image of copy.querySelectorAll("img")) image.replaceWith(image.alt);
  return copy.textContent ?? "";
}
