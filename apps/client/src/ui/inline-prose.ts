// La prosa breve che un componente scrive per una descrizione: un comando,
// una voce del menu «/», un'impostazione. Le descrizioni stanno nei cataloghi
// come testo, e qualcuna segna un termine con `**grassetto**` o una sintassi
// con gli apici inversi (`> [!note]`). Mostrarle così com'erano lasciava gli
// asterischi a vista nell'anteprima della palette (UX-024).
//
// Qui si leggono solo quei due segni, in linea: niente link, niente HTML.
// Il testo resta testo (nodi `Text`, mai `innerHTML`), quindi una descrizione
// di un plugin di terzi non può iniettare markup. Un segno che non si chiude
// resta com'è: meglio un asterisco a vista che una frase mangiata.

/// I segni in linea, nell'ordine in cui si cercano: il codice prima, perché
/// dentro gli apici inversi un asterisco è sintassi da mostrare.
const INLINE = /`([^`]+)`|\*\*([^*]+?)\*\*/g;

/// La descrizione come nodi: `code` per gli apici inversi, `strong` per il
/// grassetto, testo per il resto.
export function inlineProse(text: string): Node[] {
  const nodes: Node[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const at = match.index ?? 0;
    if (at > last) nodes.push(document.createTextNode(text.slice(last, at)));
    const [, code, strong] = match;
    const element = document.createElement(code !== undefined ? "code" : "strong");
    element.textContent = code ?? strong ?? "";
    nodes.push(element);
    last = at + match[0].length;
  }
  if (last < text.length) nodes.push(document.createTextNode(text.slice(last)));
  return nodes;
}

/// La stessa descrizione senza i segni, per ciò che si legge come testo
/// semplice: un lettore di schermo, un suggerimento.
export function plainProse(text: string): string {
  return text.replace(INLINE, (_whole, code: string | undefined, strong: string | undefined) => code ?? strong ?? "");
}
