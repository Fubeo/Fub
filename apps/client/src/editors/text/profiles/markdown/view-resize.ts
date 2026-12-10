// Un solo `ResizeObserver` per vista per i riquadri resi e le griglie della
// Live: quando uno cambia altezza l'editor rimisura. Con un osservatore per
// riquadro una nota con molti blocchi ne teneva decine, e al montaggio ognuno
// chiamava `requestMeasure` per conto suo; così è una chiamata per giro.
import type { EditorView } from "@codemirror/view";

const observers = new WeakMap<EditorView, ResizeObserver>();

/// Osserva `element`: ogni suo cambio di misura fa rimisurare `view`. Ritorna
/// lo smontaggio.
export function observeResize(view: EditorView, element: Element): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  let observer = observers.get(view);
  if (!observer) {
    observer = new ResizeObserver(() => view.requestMeasure());
    observers.set(view, observer);
  }
  observer.observe(element);
  const watching = observer;
  return () => watching.unobserve(element);
}
