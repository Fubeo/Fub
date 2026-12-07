// Contesto condiviso degli strumenti dell'astuccio PDF (T19).
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import type { PdfAnnotationSession } from "../annotation-session";
import type { PdfMarkDraft } from "../annotations";
import { pageX } from "../layout";
import { showDraftMark } from "../marks";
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
  /// Mostra sulla pagina il segno che si sta tirando, com'è adesso (uno solo
  /// alla volta); `null` lo toglie.
  draft(pageIndex: number, mark: PdfMarkDraft | null): void;
  /// Posa il segno e toglie la bozza solo quando il segno vero è sulla
  /// pagina, così fra i due non si vede un buco.
  commit(page1Based: number, mark: PdfMarkDraft): void;
}

export type PdfToolDown = (ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit) => void;

export function createToolContext(state: PdfViewState, life: Lifetime): PdfToolContext {
  let activeCancel: (() => void) | null = null;
  let draftNode: SVGElement | null = null;
  const clearDraft = (): void => {
    draftNode?.remove();
    draftNode = null;
  };
  life.add(() => activeCancel?.());
  life.add(clearDraft);

  const draft = (pageIndex: number, mark: PdfMarkDraft | null): void => {
    if (mark === null) clearDraft();
    else draftNode = showDraftMark(state, pageIndex, mark, draftNode);
  };

  const commit = (page1Based: number, mark: PdfMarkDraft): void => {
    const session = state.annotations;
    if (!session) {
      clearDraft();
      return;
    }
    const node = draftNode;
    draftNode = null;
    void session.add(page1Based, mark).finally(() => node?.remove());
  };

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
    const dragLife = openLifetime();
    let done = false;
    const finish = (cancelled: boolean): void => {
      if (done) return;
      done = true;
      dragLife.close();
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
    dragLife.listen(target, "pointermove", onMove);
    dragLife.listen(target, "pointerup", onUp);
    dragLife.listen(target, "pointercancel", onCancel);
    dragLife.listen(window, "keydown", onKey, { capture: true });
    return cancel;
  };

  return {
    state,
    annotations: state.annotations,
    live: state.els.live,
    life,
    pageAtEvent,
    drag,
    draft,
    commit,
  };
}
