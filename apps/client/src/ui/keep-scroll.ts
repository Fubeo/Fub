// Spostare un elemento nel DOM ne azzera lo scorrimento: qui lo si tiene.

/// Sposta `el` con `move` tenendo lo scorrimento di ciò che dentro scorre:
/// il browser lo azzera a ogni elemento staccato e riattaccato, e la scheda
/// Livelli di un disegno tornava in cima quando il Completo arrivava e la
/// barra rimetteva in ordine i pannelli (#587): l'ordine della barra
/// (`ui/margin/model.ts`) e quello delle schede del disegno non coincidono.
export function keepingScroll(el: HTMLElement, move: () => void): void {
  const kept: [HTMLElement, number, number][] = [];
  if (el.isConnected) {
    for (const node of [el, ...el.querySelectorAll<HTMLElement>("*")]) {
      if (node.scrollTop !== 0 || node.scrollLeft !== 0) kept.push([node, node.scrollTop, node.scrollLeft]);
    }
  }
  move();
  for (const [node, top, left] of kept) {
    node.scrollTop = top;
    node.scrollLeft = left;
  }
}
