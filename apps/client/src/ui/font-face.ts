// La faccia di un carattere fatta dai byte, pronta da usare senza `load()`.
//
// Un `FontFace` fatto da un `ArrayBuffer` è già caricato, o rifiutato, appena
// costruito, e lo dice `status`. In WebKit chi chiede la promessa di `load()` o
// di `loaded` tiene viva la faccia, coi suoi byte, finché vive la finestra,
// anche tolta da `document.fonts`: ogni documento aperto e chiuso ne lasciava
// una (#920). Chi fa una faccia dai byte passa di qui; `font-face.test.ts`
// legge i sorgenti e lo controlla.

/** Ciò che serve di una faccia; chi non dice lo stato si carica con `load()`. */
export interface LoadableFace<F> {
  readonly status?: FontFaceLoadStatus;
  load(): Promise<F>;
}

/** `face` quando si può usare; rifiuta se il browser non ne legge i byte. */
export async function readyFace<F extends LoadableFace<F>>(face: F): Promise<F> {
  if (face.status === "loaded") return face;
  if (face.status === "error") throw new Error("the browser cannot read this font");
  return face.load();
}
