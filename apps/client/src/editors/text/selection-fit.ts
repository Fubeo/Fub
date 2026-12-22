// Contiene la selezione multi-riga di CodeMirror dentro la colonna di testo.
//
// `drawSelection()` di `@codemirror/view` usa `contentDOM.getBoundingClientRect()`
// senza sottrarre `padding-left` / `padding-right` di `.cm-content`: in Fub
// quei margini (104 px a sinistra per le maniglie «+» e 96 px a destra)
// facevano sbordare il rettangolo della selezione sopra le maniglie e fuori
// dalla colonna del testo. Qui ritagliamo i rettangoli `.cm-selectionBackground`
// sul box interno di `.cm-content` senza toccare la geometria della pagina.
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { Extension } from "@codemirror/state";

export function clampSelectionRect(
  left: number,
  width: number,
  minLeft: number,
  maxRight: number,
): { left: number; width: number } {
  const right = left + width;
  const clampedLeft = Math.max(left, minLeft);
  const clampedRight = Math.min(right, maxRight);
  return {
    left: clampedLeft,
    width: Math.max(0, clampedRight - clampedLeft),
  };
}

function fitSelectionLayer(view: EditorView): void {
  const layer = view.scrollDOM.querySelector<HTMLElement>(":scope > .cm-selectionLayer");
  if (!layer || layer.children.length === 0) return;

  const contentStyle = getComputedStyle(view.contentDOM);
  const padLeft = parseFloat(contentStyle.paddingLeft) || 0;
  const padRight = parseFloat(contentStyle.paddingRight) || 0;
  if (padLeft === 0 && padRight === 0) return;

  const contentRect = view.contentDOM.getBoundingClientRect();
  const layerRect = layer.getBoundingClientRect();
  const minLeft = contentRect.left + padLeft - layerRect.left;
  const maxRight = contentRect.right - padRight - layerRect.left;
  if (maxRight <= minLeft) return;

  for (const child of layer.children) {
    if (!(child instanceof HTMLElement) || !child.classList.contains("cm-selectionBackground")) continue;
    const rawLeft = parseFloat(child.style.left);
    const rawWidth = parseFloat(child.style.width);
    if (!Number.isFinite(rawLeft) || !Number.isFinite(rawWidth)) continue;
    const next = clampSelectionRect(rawLeft, rawWidth, minLeft, maxRight);
    if (Math.abs(next.left - rawLeft) > 0.25) child.style.left = `${next.left}px`;
    if (Math.abs(next.width - rawWidth) > 0.25) child.style.width = `${next.width}px`;
  }
}

export function selectionColumnFit(): Extension {
  return ViewPlugin.fromClass(
    class {
      private scheduled = false;
      private observer: MutationObserver | null = null;
      private observedLayer: HTMLElement | null = null;

      /// Una misura già in fila arriva anche dopo `destroy` (un documento nuovo
      /// rifà i plugin, la vista resta): non deve riattaccare l'osservatore, che
      /// nessuno staccherebbe più.
      private destroyed = false;

      constructor(private readonly view: EditorView) {
        this.attachObserver();
        this.schedule();
      }

      update(update: ViewUpdate): void {
        if (
          update.selectionSet ||
          update.geometryChanged ||
          update.viewportChanged ||
          update.docChanged ||
          update.focusChanged
        ) {
          this.attachObserver();
          this.schedule();
        }
      }

      destroy(): void {
        this.destroyed = true;
        this.observer?.disconnect();
        this.observer = null;
        this.observedLayer = null;
      }

      private attachObserver(): void {
        const layer = this.view.scrollDOM.querySelector<HTMLElement>(":scope > .cm-selectionLayer");
        if (!layer || layer === this.observedLayer) return;
        this.observer?.disconnect();
        this.observedLayer = layer;
        this.observer = new MutationObserver(() => {
          fitSelectionLayer(this.view);
        });
        this.observer.observe(layer, { childList: true });
      }

      private schedule(): void {
        if (this.scheduled) return;
        this.scheduled = true;
        this.view.requestMeasure({
          read: () => {
            this.scheduled = false;
            return null;
          },
          write: () => {
            if (this.destroyed) return;
            this.attachObserver();
            fitSelectionLayer(this.view);
          },
        });
      }
    },
  );
}
