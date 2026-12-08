// La posizione e l'altezza di un contenitore che scorre, tenute a mente.
//
// Un elenco virtuale chiede a ogni disegno dove è arrivato lo scorrimento e
// quanto è alto il contenitore. Letti dal DOM dopo che il gesto ha scritto
// nella pagina, `scrollTop` e `clientHeight` costringono il browser a
// ricalcolare stile e layout prima del tempo, una volta per lettura: nei
// disegni grandi, con le regole `:has()` del tema, ogni ricalcolo costa
// qualche millisecondo (issue #576). Qui la posizione arriva dall'evento
// `scroll` e da chi la cambia con `scrollTo`, l'altezza dal
// `ResizeObserver`; tutti e due li leggono quando il layout è pulito.

import type { Lifetime } from "./lifetime";

export interface ScrollMetrics {
  /// Dove è arrivato lo scorrimento, in pixel.
  top(): number;
  /// L'altezza che si vede, riempimento compreso (`clientHeight`).
  height(): number;
  /// Porta lo scorrimento a `top`.
  scrollTo(top: number): void;
  /// Scorre di `delta` pixel; falso se lo scorrimento era già al limite.
  scrollBy(delta: number): boolean;
}

/// Tiene a mente le misure di `element` finché `life` è aperta.
export function trackScroll(element: HTMLElement, life: Lifetime): ScrollMetrics {
  // Valgono solo dopo la prima risposta dell'osservatore: prima (e dove
  // l'osservatore non risponde mai, come in happy-dom) si legge dal DOM.
  let ready = false;
  let top = 0;
  let height = 0;
  if (typeof ResizeObserver !== "undefined") {
    // Il primo ascolto dello scorrimento: chi ascolta dopo trova già la
    // posizione nuova.
    life.listen(element, "scroll", () => {
      top = element.scrollTop;
    });
    // Nascosto e rimostrato, il contenitore può perdere la posizione senza
    // un evento `scroll`: l'osservatore se ne accorge, perché l'altezza passa
    // per zero, e rilegge anche lei.
    const observer = new ResizeObserver(() => {
      ready = true;
      top = element.scrollTop;
      height = element.clientHeight;
    });
    observer.observe(element);
    life.add(() => observer.disconnect());
  }
  return {
    top: () => (ready ? top : element.scrollTop),
    height: () => (ready ? height : element.clientHeight),
    scrollTo(next) {
      element.scrollTop = next;
      // Il browser tiene la posizione dentro i limiti del contenuto; il suo
      // evento `scroll` corregge, se serve.
      top = Math.max(0, next);
    },
    scrollBy(delta) {
      const before = element.scrollTop;
      element.scrollTop = before + delta;
      // La posizione vera, dentro i limiti del contenuto.
      top = element.scrollTop;
      return top !== before;
    },
  };
}
