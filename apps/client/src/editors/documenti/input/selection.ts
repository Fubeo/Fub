// La selezione di un riquadro vista dal client: confrontare posizioni, dire se è un cursore, se un punto
// le sta dentro. Il motore resta l'autorità; qui solo ciò che serve prima di mandargli un comando (T24).
import { comparePos, sameStory } from "../engine/pos";
import type { DocPos, DocSelection } from "../engine/protocol";

export { comparePos, sameStory };

/** La selezione è un cursore: niente di scelto. */
export function isCollapsed(sel: DocSelection | null): boolean {
  return sel === null || comparePos(sel.anchor, sel.focus) === 0;
}

/** Il cursore di una selezione, all'inizio del documento quando non ce n'è una. */
export function caretOf(sel: DocSelection | null): DocSelection {
  const at = sel?.focus ?? { story: "body", path: [0], off: 0 };
  return { anchor: at, focus: at };
}

/** Il punto sta dentro la selezione, estremi compresi (il clic destro su ciò che è scelto non lo perde). */
export function contains(sel: DocSelection | null, pos: DocPos): boolean {
  if (sel === null || isCollapsed(sel)) return false;
  const ab = comparePos(sel.anchor, sel.focus);
  if (ab === null) return false;
  const [start, end] = ab < 0 ? [sel.anchor, sel.focus] : [sel.focus, sel.anchor];
  const s = comparePos(start, pos);
  const e = comparePos(pos, end);
  return s !== null && e !== null && s <= 0 && e <= 0;
}

/** Il primo e l'ultimo estremo, in ordine. */
export function ordered(sel: DocSelection): readonly [DocPos, DocPos] {
  return (comparePos(sel.anchor, sel.focus) ?? 0) <= 0 ? [sel.anchor, sel.focus] : [sel.focus, sel.anchor];
}
