// L'id `^nome` in coda a un blocco, com'è scritto nel sorgente: la stessa
// lettura per l'anteprima (`render.ts`), l'editor in Live e il link a un blocco.

import type { SyntaxNode } from "@lezer/common";

export function isAlphaNum(char: string): boolean {
  return /[\p{Alphabetic}\p{Nd}\p{Nl}\p{No}]/u.test(char);
}

export function validAnchor(id: string): boolean {
  if (id.length === 0) return false;
  for (const char of id) {
    if (char === "-" || char === "_") continue;
    if (!isAlphaNum(char)) return false;
  }
  return true;
}

export function findTrailingAnchor(slice: string): { raw: string; start: number } | null {
  const text = slice.replace(/[ \t\n]+$/, "");
  const at = text.lastIndexOf("^");
  if (at === -1) return null;
  const written = text.slice(at);
  if (/[\s]/.test(written.slice(1))) return null;
  const raw = written.slice(1);
  if (!validAnchor(raw)) return null;
  if (at > 0 && !/\s/.test(text[at - 1]!)) return null;
  return { raw, start: at };
}

/// L'id in coda al testo di un titolo, contato dall'inizio del titolo: in uno
/// sottolineato con `===` o `---` sta sopra la sottolineatura, che non è testo.
/// La stessa regola del provider (`heading_anchor`): prima dei `#` di chiusura
/// non è un id.
export function headingAnchor(source: string, node: SyntaxNode): { raw: string; start: number } | null {
  const underline = node.name.startsWith("Setext") ? node.lastChild : null;
  const to = underline?.name === "HeaderMark" ? source.lastIndexOf("\n", underline.from) : node.to;
  return findTrailingAnchor(source.slice(node.from, Math.max(node.from, to)));
}
