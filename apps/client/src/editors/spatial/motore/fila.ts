// La fila dei comandi dietro i gesti del foglio (`ctx.inFila`, #579): un
// comando chiesto dopo un clic parte quando il motore ha risposto al clic.
//
// - **Mai per sempre.** Ogni richiesta al motore ha già il suo tempo limite
//   (`TEMPO_LIMITE_MS`), ma la fila può essere lunga, o ferma su qualcosa che
//   non passa dal motore. Dopo `TEMPO_LIMITE_MS` il comando rinuncia: non
//   parte più, nemmeno se la fila si libera dopo, e la fila va avanti.
// - **Mai a sorpresa.** Un'attesa che si sente (`TARDA_MS`) si dice.
// - **Mai sé stesso.** La fila si guarda quando si chiede il comando. Chi lo
//   chiede da dentro l'applicazione di un esito non deve aspettarlo lì: parte
//   appena quell'esito è applicato.

import { TEMPO_LIMITE_MS } from "./sessione";

/// Quanto un comando aspetta in silenzio.
export const TARDA_MS = 1_000;

/// Mette `lavoro` in fila; `tarda` si chiama se l'attesa si sente. `null` se
/// la fila non si è liberata in tempo, e `lavoro` non è partito.
export type InFila = <T>(lavoro: () => Promise<T>, tarda?: () => void) => Promise<T | null>;

/// Fa partire `lavoro` quando `prima` è finita, o rende `null` (`InFila`).
export function dopoLaFila<T>(prima: Promise<unknown>, lavoro: () => Promise<T>, tarda?: () => void): Promise<T | null> {
  return new Promise<boolean>((resolve) => {
    const avviso = setTimeout(() => tarda?.(), TARDA_MS);
    const scadenza = setTimeout(() => libera(false), TEMPO_LIMITE_MS);
    const libera = (tocca: boolean): void => {
      clearTimeout(avviso);
      clearTimeout(scadenza);
      resolve(tocca);
    };
    prima.then(() => libera(true), () => libera(true));
  }).then((tocca) => (tocca ? lavoro() : null));
}
