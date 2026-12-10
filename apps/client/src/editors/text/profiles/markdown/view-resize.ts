// Un solo `ResizeObserver` per vista per i riquadri resi e le griglie della
// Live: quando uno cambia altezza l'editor rimisura. Con un osservatore per
// riquadro una nota con molti blocchi ne teneva decine, e al montaggio ognuno
// chiamava `requestMeasure` per conto suo; così è una chiamata per giro.
import type { EditorView } from "@codemirror/view";

const observers = new WeakMap<EditorView, ResizeObserver>();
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
  let observer = observers.get(view);
  if (!observer) {
    observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const box = entry.borderBoxSize?.[0];
        if (box) sizeListeners.get(entry.target)?.(box.blockSize);
      }
      view.requestMeasure();
    });
    observers.set(view, observer);
  }
  if (onSize) sizeListeners.set(element, onSize);
  observer.observe(element);
  const watching = observer;
  return () => {
    watching.unobserve(element);
    sizeListeners.delete(element);
  };
}
