// La bandiera di sviluppo dell'editor nuovo dei documenti (piano dell'editor
// Word, T21): con `?documenti=wordcraft` nell'indirizzo, un `.docx`, un
// `.odt`, un `.rtf` o un `.doc` si aprono nella superficie di WordCraft
// invece che nell'editor di oggi (`editors/rich/`). La legge soltanto una
// build di sviluppo (il banco, `npm run dev`): nella build vera la bandiera
// non esiste e l'editor di oggi resta quello di tutti, finché il piano non lo
// sostituisce (T32, che toglie questo file).
//
// È l'unico posto che la legge: chi deve sapere quale editor si apre chiede
// qui.

/** Il valore di `documenti` che accende l'editor nuovo. */
export const DOCUMENTI_FLAG = "wordcraft";

/**
 * L'editor nuovo dei documenti è acceso: build di sviluppo e
 * `?documenti=wordcraft` nell'indirizzo. `dev` e `search` sono per le prove.
 */
export function editorDocumentiNuovo(
  search: string = typeof location === "undefined" ? "" : location.search,
  dev: boolean = import.meta.env.DEV,
): boolean {
  if (!dev) return false;
  return new URLSearchParams(search).get("documenti") === DOCUMENTI_FLAG;
}
