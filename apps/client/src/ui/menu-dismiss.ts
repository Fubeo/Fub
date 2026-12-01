// Quando un clic fuori chiude il menu contestuale.
//
// Il primo clic fuori chiude. Il `click` sul `document`, da solo, non bastava:
// chi lo ferma prima che arrivi (la freccia di una cartella dell'albero, che
// fa `stopPropagation` per non aprire la riga) lasciava il menu appeso sopra
// l'albero cambiato, e si chiudeva solo con Esc (UX-200). Così il gesto si
// ascolta anche in cattura: un puntatore premuto fuori e rilasciato chiude,
// prima che qualunque ascoltatore della pagina possa fermarlo. Il `click`
// resta per i clic che non vengono da un puntatore (Invio su un pulsante fuori).
//
// Si chiude al rilascio, non alla pressione: alla pressione il fuoco non si è
// ancora mosso, e la regola del fuoco qui sotto guarda dove il clic l'ha
// lasciato. Il pulsante che ha aperto il menu non conta come fuori per il
// puntatore: il suo `click` lo richiude da sé (`aria-expanded`), e chiudere
// prima gli farebbe credere il menu chiuso, e lo riaprirebbe.
import { keepFocusWhereItIs } from "./a11y";
import type { Lifetime } from "./lifetime";

/// Ciò che conta come dentro il menu per un clic: il menu e i suoi sottomenu,
/// la barra che gli sta accanto, e chi si dichiara suo (`data-menu-keep`).
export const MENU_SURFACE = ".context-menu, .context-strip, [data-menu-keep]";

function inside(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(MENU_SURFACE) !== null;
}

/// Chiude con `close` al primo clic fuori dal menu. `opener` è il pulsante che
/// l'ha aperto, se ce n'è uno. Gli ascoltatori vivono quanto `lifetime`, e si
/// attaccano al giro dopo: il clic che ha aperto il menu non lo richiude.
export function dismissOnOutside(lifetime: Lifetime, opener: HTMLElement | null, close: () => void): void {
  const outside = (): void => {
    // Il clic che ha dato il fuoco a qualcosa fuori (il testo della nota, un
    // campo, un altro pulsante) glielo lascia: il menu e i suoi sottomenu non
    // lo riportano al pulsante che li aveva aperti. Un clic su ciò che non
    // prende il fuoco lo lascia al `body`, e allora torna al pulsante, come
    // con Escape o una voce scelta da tastiera.
    const taker = document.activeElement;
    if (taker instanceof HTMLElement && taker !== document.body && !inside(taker)) {
      keepFocusWhereItIs((root) => root.classList.contains("context-menu"));
    }
    close();
  };
  // Il puntatore premuto fuori: chiude se si rilascia (un trascinamento che
  // comincia fuori e finisce dentro non chiude, come un clic).
  let armed = false;
  const press = (e: PointerEvent): void => {
    armed = !inside(e.target) && !(opener !== null && e.target instanceof Node && opener.contains(e.target));
  };
  const release = (e: PointerEvent): void => {
    if (!armed) return;
    armed = false;
    if (!inside(e.target)) outside();
  };
  const click = (e: MouseEvent): void => {
    if (!inside(e.target)) outside();
  };
  // Un menu chiuso prima del giro dopo non lascia ascoltatori: il timer è suo.
  const attach = setTimeout(() => {
    lifetime.listen(document, "pointerdown", press, { capture: true });
    lifetime.listen(document, "pointerup", release, { capture: true });
    lifetime.listen(document, "click", click);
  }, 0);
  lifetime.add(() => clearTimeout(attach));
}
