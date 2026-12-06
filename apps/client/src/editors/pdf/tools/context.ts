// Contesto condiviso degli strumenti dell'astuccio PDF (T19).
import type { Lifetime } from "../../../ui/lifetime";
import type { PdfAnnotationSession } from "../annotation-session";
import { pageX } from "../layout";
import type { PdfViewState } from "../state";

export interface PdfPointHit {
  readonly pageIndex: number;
  readonly x: number;
  readonly y: number;
}

export interface PdfToolContext {
  readonly state: PdfViewState;
  readonly annotations: PdfAnnotationSession | null;
  readonly live: HTMLCanvasElement;
  readonly life: Lifetime;
  pageAtEvent(e: PointerEvent): PdfPointHit | null;
  drag(
    e: PointerEvent,
    onMove: (ev: PointerEvent) => void,
    onEnd: (cancelled: boolean) => void,
  ): () => void;
}

export type PdfToolDown = (ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit) => void;

export function createToolContext(state: PdfViewState, life: Lifetime): PdfToolContext {
  let activeCancel: (() => void) | null = null;
  life.add(() => activeCancel?.());

  const pageAtEvent = (e: PointerEvent): PdfPointHit | null => {
    if (!state.laid || state.doc.state !== "ready") return null;
    const rect = state.els.scroll.getBoundingClientRect();
    const sx = e.clientX - rect.left + state.els.scroll.scrollLeft;
    const sy = e.clientY - rect.top + state.els.scroll.scrollTop;
    for (const rec of state.pages.values()) {
      const box = state.layout.pages[rec.i];
      const size = state.doc.pages[rec.i];
      if (!box || !size || box.width <= 0 || box.height <= 0) continue;
      const px = pageX(state.layout, rec.i, state.cw);
      if (sx >= px && sx <= px + box.width && sy >= box.top && sy <= box.top + box.height) {
        return {
          pageIndex: rec.i,
          x: ((sx - px) / box.width) * size[0],
          y: ((sy - box.top) / box.height) * size[1],
        };
      }
    }
    return null;
  };

  const drag = (
    e: PointerEvent,
    onMove: (ev: PointerEvent) => void,
    onEnd: (cancelled: boolean) => void,
  ): (() => void) => {
    activeCancel?.();
    const target = state.els.scroll;
    let done = false;
    const finish = (cancelled: boolean): void => {
      if (done) return;
      done = true;
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      if (activeCancel === cancel) activeCancel = null;
      onEnd(cancelled);
    };
    const onUp = (): void => finish(false);
    const onCancel = (): void => finish(true);
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        finish(true);
      }
    };
    const cancel = (): void => finish(true);
    activeCancel = cancel;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // Ambienti di prova
    }
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    return cancel;
  };

  return {
    state,
    annotations: state.annotations,
    live: state.els.live,
    life,
    pageAtEvent,
    drag,
  };
}
