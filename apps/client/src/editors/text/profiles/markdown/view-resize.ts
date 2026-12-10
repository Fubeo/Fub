// Un solo `ResizeObserver` per vista per i riquadri resi e le griglie della
// Live: quando uno cambia altezza l'editor rimisura. Con un osservatore per
// riquadro una nota con molti blocchi ne teneva decine, e al montaggio ognuno
// chiamava `requestMeasure` per conto suo; così è una chiamata per giro.
import type { EditorView } from "@codemirror/view";

/// L'osservatore della vista e quanti elementi guarda: quando l'ultimo
/// smonta, l'osservatore si scollega e la vista non ne tiene più uno.
const observers = new WeakMap<EditorView, { observer: ResizeObserver; watched: number }>();
/// Chi vuole anche l'altezza nuova di un elemento (per ricordarla come stima):
/// la porta già l'osservatore, senza leggere il disegno.
const sizeListeners = new WeakMap<Element, (blockSize: number) => void>();

/// Osserva `element`: ogni suo cambio di misura fa rimisurare `view` e, se c'è,
/// passa a `onSize` la sua altezza nuova. Ritorna lo smontaggio.
export function observeResize(
  view: EditorView,
  element: Element,
  onSize?: (blockSize: number) => void,
): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  let shared = observers.get(view);
  if (!shared) {
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const box = entry.borderBoxSize?.[0];
        if (box) sizeListeners.get(entry.target)?.(box.blockSize);
      }
      view.requestMeasure();
    });
    shared = { observer, watched: 0 };
    observers.set(view, shared);
  }
  if (onSize) sizeListeners.set(element, onSize);
  shared.observer.observe(element);
  shared.watched += 1;
  const watching = shared;
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    watching.observer.unobserve(element);
    sizeListeners.delete(element);
    watching.watched -= 1;
    if (watching.watched === 0) {
      watching.observer.disconnect();
      if (observers.get(view) === watching) observers.delete(view);
    }
  };
}
