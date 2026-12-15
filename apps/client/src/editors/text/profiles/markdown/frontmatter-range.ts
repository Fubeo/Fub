// Il frontmatter in cima a una nota: dove sta e se la prima riga lo apre.
// Diviso da `render.ts`, che lo riesporta.

// Initial `---` block (optional BOM) closed by `---`/`...`. The body must hold
// a `:` (or be empty) so a leading rule plus heading is not misread.
export function detectFrontmatter(source: string): { from: number; to: number } | null {
  const first = openingLine(source, true)!;
  if (!first.opens) return null;
  const firstEnd = first.end;
  let pos = firstEnd + 1;
  for (;;) {
    const next = source.indexOf("\n", pos);
    const line = (next === -1 ? source.slice(pos) : source.slice(pos, next)).trim();
    if (line === "---" || line === "...") {
      const to = next === -1 ? source.length : next + 1;
      const inner = source.slice(firstEnd + 1, pos);
      if (inner.trim() === "" || inner.includes(":")) return { from: 0, to };
      return null;
    }
    if (next === -1) return null;
    pos = next + 1;
  }
}

/// Quanto testo guardare in cima al documento: il frontmatter sta lì, e un
/// documento enorme non va copiato per intero a ogni battuta.
const FRONTMATTER_WINDOW = 64 * 1024;

/// Quanta cima basta per dire se la prima riga apre un frontmatter: una riga
/// più lunga non è `---`, salvo che sia `---` fra tanti spazi.
export const FIRST_LINE_WINDOW = 256;

/// La prima riga di una sorgente: dove finisce (l'indice del suo `\n`, -1 se
/// non c'è nella cima guardata) e se è `---`, cioè se il frontmatter potrebbe
/// cominciare qui.
export interface FirstLine {
  readonly end: number;
  readonly opens: boolean;
}

/// La regola unica di «la prima riga apre un frontmatter», per
/// `frontmatterRange` e per la resa a ogni battuta (`firstLineOf`): dopo un
/// BOM facoltativo, una riga che tolti gli spazi è `---` e finisce con un a
/// capo, come la legge `detectFrontmatter`. `head` è la cima della sorgente,
/// `whole` dice se è tutta. `null` quando la cima non basta a decidere: niente
/// a capo, e ciò che c'è potrebbe ancora diventare `---` fra spazi.
export function openingLine(head: string, whole: boolean): FirstLine | null {
  const start = head.startsWith("﻿") ? 1 : 0;
  const end = head.indexOf("\n", start);
  if (end !== -1) return { end, opens: head.slice(start, end).trim() === "---" };
  if (whole || !/^\s*-{0,3}\s*$/.test(head.slice(start))) return { end: -1, opens: false };
  return null;
}

/// Il frontmatter di un documento CodeMirror, guardando solo la sua cima: un
/// documento che non comincia con `---` non si copia affatto.
export function frontmatterRange(doc: { length: number; sliceString(from: number, to?: number): string }): { from: number; to: number } | null {
  const head = doc.sliceString(0, Math.min(doc.length, FIRST_LINE_WINDOW));
  if (openingLine(head, head.length === doc.length)?.opens === false) return null;
  return detectFrontmatter(doc.sliceString(0, Math.min(doc.length, FRONTMATTER_WINDOW)));
}
