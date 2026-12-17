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

/**
 * Il formato con cui l'editor nuovo apre `id` a pacchetto (T21b), o `null`:
 * bandiera spenta, o non è un documento. Un documento aperto a pacchetto non
 * ha la sessione di testo: lo legge, lo salva e lo mette in bozza la sessione
 * del pacchetto (`state/document-session-package.ts`).
 */
export function packageFormatOf(id: string, enabled: boolean = editorDocumentiNuovo()): string | null {
  if (!enabled) return null;
  const name = (id.split("#")[0] ?? id).toLowerCase();
  return /\.(docx|odt|rtf|doc|dot)$/.exec(name)?.[1] ?? null;
}
