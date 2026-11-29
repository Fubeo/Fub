// La spiegazione di una voce del menu (`MenuItem.description`): dove sta e
// chi la vede, come nel prototipo della cornice (`.m-i .lb small`).

import type { RowHandle } from "../kit/row";

/// Mette la spiegazione di `row` al suo posto e torna il pezzo dopo cui va la
/// spunta di una scelta. Senza una scorciatoia sta sotto il nome, piccola e in
/// grigio: nome e spiegazione stanno in una griglia (`menu-text`, la `.lb` del
/// prototipo) e la voce resta una riga, con la figura e la freccia centrate.
/// Con una scorciatoia la sente soltanto chi ascolta (`menu-quiet`); il perché
/// di una voce spenta si vede sempre. Una voce con le strisce dei colori o col
/// percorso (`inline`) resta su una linea sola.
export function placeMenuNote(row: RowHandle, options: { hint: boolean; disabled: boolean; inline: boolean }): HTMLElement {
  const { label, note } = row;
  if (note === null) return label;
  if (options.hint && !options.disabled) note.classList.add("menu-quiet");
  if (options.hint || options.inline) return note;
  const text = document.createElement("span");
  text.className = "menu-text";
  label.before(text);
  text.append(label, note);
  return text;
}
