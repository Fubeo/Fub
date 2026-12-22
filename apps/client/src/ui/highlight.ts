// **Un estratto con le porzioni evidenziate**, come nodi DOM.
//
// Nasce come funzione privata del pannello della ricerca e diventa un modulo
// quando la ricerca dentro la nota aperta (§21.4) è diventata la seconda
// superficie che mostra estratti. Non è una comodità: le due invarianti qui
// sotto sono il genere di cosa che, riscritta una seconda volta, si riscrive
// per il 95% — e il 5% che manca è un buco di sicurezza o una parola tagliata a
// metà su un accento.
//
// Due invarianti in una funzione sola:
//
// - il testo del provider entra **solo** come `textContent`/nodo di testo, mai
//   come HTML: un provider non può iniettare markup (vedi `DocumentMatch`);
// - gli offset arrivano in **byte UTF-8** (è la valuta degli `Span` in tutto il
//   modello) mentre le stringhe JS sono UTF-16: si taglia sui byte e si
//   decodifica, invece di fingere che gli indici coincidano — con l'italiano
//   accentato non coinciderebbero quasi mai.
import type { Span } from "../host/contract";
import { searchKey } from "../rules/mirrored";

export function highlighted(snippet: string, highlights: Span[]): DocumentFragment {
  const frag = document.createDocumentFragment();
  const bytes = new TextEncoder().encode(snippet);
  const decoder = new TextDecoder();
  let pos = 0;
  for (const h of highlights) {
    // Un intervallo che torna indietro, che esce dall'estratto o che è vuoto si
    // scarta invece di far saltare il disegno: gli offset li manda un provider,
    // e la shell non è il posto in cui un provider sbagliato fa danno.
    if (h.start < pos || h.end > bytes.length || h.start >= h.end) continue;
    frag.append(decoder.decode(bytes.subarray(pos, h.start)));
    const mark = document.createElement("mark");
    mark.textContent = decoder.decode(bytes.subarray(h.start, h.end));
    frag.append(mark);
    pos = h.end;
  }
  frag.append(decoder.decode(bytes.subarray(pos)));
  return frag;
}

/// **Le parole cercate dentro un nome**, per le liste che propongono note
/// (il quick switcher). Qui non c'è un provider che manda offset: il nome è
/// della shell e la domanda è dell'utente, quindi le porzioni si trovano qui —
/// ogni parola della domanda, senza badare a maiuscole né ad accenti (la regola
/// dell'indice, `searchKey`), la prima volta che compare e senza sovrapporsi. Il testo entra comunque solo come nodi di
/// testo.
export function markedTerms(text: string, query: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  // Togliere un accento può accorciare il testo (`e` + accento combinante): si
  // piega una lettera per volta, coi suoi accenti, e si ricorda da dove viene.
  let lower = "";
  const from: number[] = [];
  const to: number[] = [];
  for (const letter of text.matchAll(/[^][\u0300-\u036f]*/gu)) {
    const key = /\s/u.test(letter[0]) ? letter[0] : searchKey(letter[0]);
    for (let unit = 0; unit < key.length; unit++) {
      from.push(letter.index);
      to.push(letter.index + letter[0].length);
    }
    lower += key;
  }
  const terms = [...new Set(searchKey(query).split(/\s+/).filter(Boolean))]
    .sort((a, b) => b.length - a.length);
  const ranges: [number, number][] = [];
  for (const term of terms) {
    let next = 0;
    while (next <= lower.length - term.length) {
      const at = lower.indexOf(term, next);
      if (at < 0) break;
      const end = at + term.length;
      if (!ranges.some(([s, e]) => at < e && end > s)) {
        ranges.push([at, end]);
        break;
      }
      next = at + 1;
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  let pos = 0;
  for (const [first, after] of ranges) {
    const start = from[first]!;
    const end = to[after - 1]!;
    frag.append(text.slice(pos, start));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(start, end);
    frag.append(mark);
    pos = end;
  }
  frag.append(text.slice(pos));
  return frag;
}
