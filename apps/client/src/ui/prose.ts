// **Le frasi dichiarate, con i loro due segni.**
//
// Le descrizioni che arrivano dal confine (un'impostazione, un comando, una
// voce del «/») le scrive chi dichiara, e chi dichiara scrive come si scrive in
// un file Markdown: un nome di cartella o un valore fra apici inversi
// («Con `./` davanti»), una parola che conta fra due asterischi doppi
// («**decise**»). La shell li mostra per quello che dicono, non coi loro segni:
// il codice in monospazio, la parola in grassetto.
//
// Il vocabolario è **chiuso e piccolo**, e non è Markdown: due segni soli, mai
// HTML, mai collegamenti, e ogni pezzo entra con `textContent`. Una frase che
// arriva da un componente di fuori non può quindi portare né un tag né un
// attributo; un segno spaiato resta com'è, testo.

/// Un pezzo di una frase: parole, codice o parole messe in evidenza.
export type ProsePart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "code"; readonly text: string }
  | { readonly kind: "strong"; readonly text: string };

/// I pezzi di una frase. Gli apici inversi si leggono prima: dentro il codice
/// due asterischi sono codice (`**/*.md`), non un grassetto.
export function proseParts(text: string): ProsePart[] {
  const parts: ProsePart[] = [];
  text.split(/`([^`]+)`/).forEach((chunk, index) => {
    if (chunk === "") return;
    if (index % 2 === 1) {
      parts.push({ kind: "code", text: chunk });
      return;
    }
    chunk.split(/\*\*([^*]+)\*\*/).forEach((piece, at) => {
      if (piece === "") return;
      parts.push({ kind: at % 2 === 1 ? "strong" : "text", text: piece });
    });
  });
  return parts;
}

/// La frase come si legge, senza i segni: per un lettore di schermo che la
/// sente con la riga, per un suggerimento, per una ricerca.
export function proseText(text: string): string {
  return proseParts(text).map((part) => part.text).join("");
}

/// La frase come nodi: il codice in un `<code>`, l'evidenza in uno `<strong>`,
/// tutto con `textContent`.
export function proseNodes(text: string): Node[] {
  return proseParts(text).map((part): Node => {
    if (part.kind === "text") return document.createTextNode(part.text);
    const el = document.createElement(part.kind);
    el.textContent = part.text;
    return el;
  });
}
