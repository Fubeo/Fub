// Gli indirizzi dei PDF e la riga «Pagina N di M»: ciò che il controllo dei
// documenti, il registro degli editor e il visore leggono senza il visore. Sta
// fuori da `pdf-engine.ts` e `editors/pdf/` perché il motore e la vista arrivano
// con un `import()` soltanto quando si apre un PDF.

/** Il frammento `#page=3` / `?page=3` di un DocId: 1-based, come i lettori. */
export function pdfPageFromFragment(id: string): number | null {
  const hash = id.indexOf("#");
  const query = id.indexOf("?");
  let fragment = "";
  if (hash >= 0) fragment = id.slice(hash + 1);
  else if (query >= 0) fragment = id.slice(query + 1);
  if (!fragment) return null;
  const match = /(?:^|&)page=(\d+)(?=&|$)/.exec(fragment);
  if (!match) return null;
  const page = Number(match[1]);
  if (!Number.isSafeInteger(page) || page < 1) return null;
  return page;
}

/** La pagina che un link chiede col suo frammento: un `page=` che non dice una
 *  pagina (`page=0`, `page=abc`) apre la prima, non dov'era il PDF. */
export function pdfPageFromLink(fragment: string): number | null {
  return pdfPageFromFragment(`#${fragment}`) ?? (/(?:^|&)page=/.test(fragment) ? 1 : null);
}

/** L'id senza frammento: `doc/manuale.pdf#page=3` nomina il PDF. */
export function pdfIdWithoutFragment(id: string): string {
  const hash = id.indexOf("#");
  const query = id.indexOf("?");
  const cut = hash >= 0 ? hash : query;
  return cut >= 0 ? id.slice(0, cut) : id;
}
