// Il link che una Relazione scrive per una nota.
//
// Sta qui, da solo, perché lo usano due chunk: l'editor delle Relazioni
// (`state/relations.ts`, che arriva con un `import()`) e la riga «Collegata
// da» della testata (`page/properties/row.ts`), che sta nel chunk che apre la
// nota e non deve tirarsi dietro la ricerca e la creazione delle note.

/// Il link che una Relazione scrive per un documento: la pagina intera, senza
/// `.md` (`[[Libri/Dune]]`), che si risolve da ogni nota.
export function relationLink(doc: string): string {
  return `[[${doc.replace(/\.md$/i, "")}]]`;
}
