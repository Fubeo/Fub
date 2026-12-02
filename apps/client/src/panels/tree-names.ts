// I nomi lunghi che cominciano allo stesso modo, nell'albero.
//
// Un export di Notion porta spesso fratelli come «Riunione del consiglio di
// classe — 3 marzo» e «Riunione del consiglio di classe — 17 aprile»: tagliati
// in fondo, nella colonna stretta dell'albero diventano due righe identiche.
// Qui il nome si divide dove smette di somigliare ai fratelli: l'inizio in
// comune cede per primo (fino a pochi caratteri e i puntini), e la parte che
// distingue resta in vista. Il nome intero lo dice il suggerimento della riga,
// che porta il path (`explorer-rows.ts`).

/// Quanti caratteri deve avere l'inizio in comune perché valga la pena
/// dividere: sotto, un taglio in fondo non confonde nessuno.
export const SHARED_MIN = 12;

/// I caratteri dopo cui una parola finisce: il taglio cade lì, non a metà di
/// una parola.
const BOUNDARY = /[\s\-_.,;:()[\]{}—–/]/u;

/// La lunghezza dell'inizio in comune di due nomi, in unità UTF-16.
function sharedLength(a: string, b: string): number {
  const most = Math.min(a.length, b.length);
  let index = 0;
  while (index < most && a.charCodeAt(index) === b.charCodeAt(index)) index++;
  return index;
}

/// Per ogni nome, dove comincia la parte che lo distingue dai fratelli: dopo
/// l'inizio più lungo che ha in comune con uno di loro, riportato all'ultimo
/// confine di parola. 0 quando non serve dividere: l'inizio in comune è corto,
/// o il nome è tutto lì dentro.
export function distinctStarts(names: readonly string[]): number[] {
  const order = names.map((_, index) => index).sort((a, b) => (names[a]! < names[b]! ? -1 : names[a]! > names[b]! ? 1 : 0));
  const shared = new Array<number>(names.length).fill(0);
  // Fra nomi in ordine, l'inizio più lungo in comune con un altro è quello
  // con un vicino.
  for (let step = 1; step < order.length; step++) {
    const a = order[step - 1]!;
    const b = order[step]!;
    const length = sharedLength(names[a]!, names[b]!);
    shared[a] = Math.max(shared[a]!, length);
    shared[b] = Math.max(shared[b]!, length);
  }
  return names.map((name, index) => {
    const length = shared[index]!;
    if (length < SHARED_MIN || length >= name.length) return 0;
    // L'inizio in comune finisce proprio su un confine: la parte che
    // distingue comincia subito dopo. Altrimenti si torna all'ultimo.
    let cut = BOUNDARY.test(name[length]!) ? length + 1 : length;
    while (cut > 0 && !BOUNDARY.test(name[cut - 1]!)) cut--;
    return cut >= SHARED_MIN / 2 ? cut : 0;
  });
}

/// Divide i nomi delle righe dirette di un livello dell'albero (`ul`) dove
/// smettono di somigliarsi. Il testo di `.row-name` resta il nome intero, per
/// chi lo legge (il nome accessibile della voce) e per chi lo cerca; una
/// eventuale estensione (`.row-ext`) resta in coda.
export function distinguishSiblings(ul: HTMLElement): void {
  const spans = Array.from(ul.querySelectorAll<HTMLElement>(":scope > li > .tree-row > .row-name"));
  const parts = spans.map((span) => {
    const ext = span.querySelector<HTMLElement>(":scope > .row-ext");
    const full = span.textContent ?? "";
    const base = ext ? full.slice(0, full.length - (ext.textContent?.length ?? 0)) : full;
    return { span, ext, base };
  });
  distinctStarts(parts.map((each) => each.base)).forEach((start, index) => {
    if (start === 0) return;
    const { span, ext, base } = parts[index]!;
    const head = document.createElement("span");
    head.className = "row-name-head";
    head.textContent = base.slice(0, start);
    const tail = document.createElement("span");
    tail.className = "row-name-tail";
    tail.textContent = base.slice(start);
    span.classList.add("divisa");
    span.replaceChildren(head, tail, ...(ext ? [ext] : []));
  });
}
