// La bandiera di sviluppo del vassoio del foglio (piano della cornice
// Office, T36): con `?foglio=vassoio` nell'indirizzo, una cartella di Excel
// si apre col vassoio comune della cornice (`vassoio.ts`) al posto del
// nastro (`ribbon/ribbon.ts`). La legge soltanto una build di sviluppo (il
// banco, `npm run dev`): nella build vera la bandiera non esiste e il nastro
// resta quello di tutti, finché il piano non lo toglie (T43, che toglie
// anche questo file).
//
// È l'unico posto che la legge: chi deve sapere che cosa si monta sopra la
// barra della formula chiede qui.

/** Il valore di `foglio` che accende il vassoio. */
export const VASSOIO_FLAG = "vassoio";

/**
 * Il vassoio è acceso: build di sviluppo e `?foglio=vassoio` nell'indirizzo.
 * `dev` e `search` sono per le prove.
 */
export function trayWanted(
  search: string = typeof location === "undefined" ? "" : location.search,
  dev: boolean = import.meta.env.DEV,
): boolean {
  if (!dev) return false;
  return new URLSearchParams(search).get("foglio") === VASSOIO_FLAG;
}
