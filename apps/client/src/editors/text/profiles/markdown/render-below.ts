// La resa sotto la sorgente: un blocco che col cursore dentro si scrive per
// forza come testo (una nota incorporata, la scheda di un link) resta a vista
// sotto la sua riga, dov'era. Entrando la pagina scende di una riga invece di
// chiudersi attorno al punto cliccato.
import { type EditorView, WidgetType } from "@codemirror/view";

/// Quanto si aspetta, mentre si scrive, prima di rifare la resa: un nome a
/// metà chiederebbe all'host una nota per ogni lettera.
const REDRAW_MS = 400;

interface Mounted {
  shown: WidgetType;
  dom: HTMLElement;
  timer: ReturnType<typeof setTimeout> | undefined;
}
const mounted = new WeakMap<HTMLElement, Mounted>();

/// Il widget `inner`, com'è a riposo, sotto la sorgente del suo blocco. Mentre
/// la sorgente cambia resta quello di prima, finché non ci si ferma.
export class BelowWidget extends WidgetType {
  constructor(readonly inner: WidgetType) { super(); }
  eq(other: BelowWidget): boolean { return this.inner.constructor === other.inner.constructor && this.inner.eq(other.inner); }
  get estimatedHeight(): number { return this.inner.estimatedHeight; }
  toDOM(view: EditorView): HTMLElement {
    const root = document.createElement("div");
    root.className = "cm-fub-below";
    root.contentEditable = "false";
    const dom = this.inner.toDOM(view);
    root.append(dom);
    mounted.set(root, { shown: this.inner, dom, timer: undefined });
    return root;
  }
  updateDOM(root: HTMLElement, view: EditorView): boolean {
    const now = mounted.get(root);
    if (!now) return false;
    clearTimeout(now.timer);
    now.timer = setTimeout(() => {
      if (mounted.get(root) !== now) return;
      const dom = this.inner.toDOM(view);
      now.dom.replaceWith(dom);
      now.shown.destroy(now.dom);
      now.dom = dom;
      now.shown = this.inner;
      view.requestMeasure();
    }, REDRAW_MS);
    return true;
  }
  destroy(root: HTMLElement): void {
    const now = mounted.get(root);
    if (!now) return;
    clearTimeout(now.timer);
    mounted.delete(root);
    now.shown.destroy(now.dom);
  }
  ignoreEvent(event: Event): boolean { return this.inner.ignoreEvent(event); }
}
