// La selezione di un riquadro vista dal client: confrontare posizioni, dire se è un cursore, se un punto
// le sta dentro. Il motore resta l'autorità; qui solo ciò che serve prima di mandargli un comando (T24).
import type { DocPos, DocSelection, DocStory } from "../engine/protocol";

/** Due posizioni della stessa storia: il testo, o la stessa intestazione, nota o commento. */
export const sameStory = (a: DocStory, b: DocStory): boolean =>
  a === b || (typeof a === "object" && typeof b === "object" && a.part === b.part);

/** L'ordine di due posizioni della stessa storia (negativo se `a` viene prima); `null` fra storie diverse. */
export function comparePos(a: DocPos, b: DocPos): number | null {
  if (!sameStory(a.story, b.story)) return null;
  const n = Math.min(a.path.length, b.path.length);
  for (let i = 0; i < n; i++) {
    const d = a.path[i]! - b.path[i]!;
    if (d !== 0) return d;
  }
  return a.path.length - b.path.length || a.off - b.off;
}

/** La selezione è un cursore: niente di scelto. */
export function isCollapsed(sel: DocSelection | null): boolean {
  return sel === null || comparePos(sel.anchor, sel.focus) === 0;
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
