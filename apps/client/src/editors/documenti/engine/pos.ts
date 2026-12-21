// L'ordine delle posizioni del motore: lo leggono la selezione (`input/`) e i pannelli (`side/`).
import type { DocPos, DocStory } from "./protocol";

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
