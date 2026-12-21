// Contesto condiviso degli strumenti dell'astuccio PDF (T19).
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import type { PdfAnnotationSession } from "../annotation-session";
import { hit as hitMark, type PdfMark, type PdfMarkDraft } from "../annotations";
import { pageX } from "../layout";
import { showDraftMark } from "../marks";
import type { PdfViewState } from "../state";

export interface PdfPointHit {
  readonly pageIndex: number;
  readonly x: number;
  readonly y: number;
  /// Pixel dello schermo per punto della pagina.
  readonly zp: number;
  /// La misura della pagina, in punti.
  readonly w: number;
  readonly h: number;
}

export interface PdfToolContext {
  readonly state: PdfViewState;
  readonly annotations: PdfAnnotationSession | null;
  readonly live: HTMLCanvasElement;
  readonly life: Lifetime;
  /// Il punto sotto il puntatore; `null` fuori dalle pagine.
  pageAtEvent(e: PointerEvent): PdfPointHit | null;
  /// Il punto del puntatore sulla pagina `pageIndex`, tenuto al suo bordo
  /// quando il puntatore ne esce: un gesto resta sulla pagina dove comincia.
  pointOn(pageIndex: number, e: PointerEvent): PdfPointHit | null;
  /// C'è un gesto in corso: un altro puntatore non ne comincia uno suo.
  busy(): boolean;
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

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/// Gli eventi che il browser ha raccolto in `e`, o `e` stesso.
export function coalesced(e: PointerEvent): readonly PointerEvent[] {
  const all = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
  return all.length > 0 ? all : [e];
}

/// Il segno più in alto entro `tol` punti da `(x, y)`.
export function topMark(marks: readonly PdfMark[], x: number, y: number, tol: number): PdfMark | null {
  for (let k = marks.length - 1; k >= 0; k--) if (hitMark(marks[k]!, x, y, tol)) return marks[k]!;
  return null;
}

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

  /// Il punto del puntatore nelle coordinate della pagina, anche fuori da essa.
  const pointAt = (pageIndex: number, e: PointerEvent): PdfPointHit | null => {
    const box = state.layout.pages[pageIndex];
    const size = state.doc.pages[pageIndex];
    if (!box || !size || box.width <= 0 || box.height <= 0) return null;
    const rect = state.els.scroll.getBoundingClientRect();
    const [w, h] = size;
    return {
      pageIndex,
      x: ((e.clientX - rect.left + state.els.scroll.scrollLeft - pageX(state.layout, pageIndex, state.cw)) / box.width) * w,
      y: ((e.clientY - rect.top + state.els.scroll.scrollTop - box.top) / box.height) * h,
      zp: box.width / w,
      w,
      h,
    };
  };

  const pointOn = (pageIndex: number, e: PointerEvent): PdfPointHit | null => {
    const p = pointAt(pageIndex, e);
    return p && { ...p, x: clamp(p.x, 0, p.w), y: clamp(p.y, 0, p.h) };
  };

  const pageAtEvent = (e: PointerEvent): PdfPointHit | null => {
    if (!state.laid || state.doc.state !== "ready") return null;
    for (const rec of state.pages.values()) {
      const p = pointAt(rec.i, e);
      if (p && p.x >= 0 && p.y >= 0 && p.x <= p.w && p.y <= p.h) return p;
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
    const pointer = e.pointerId;
    const dragLife = openLifetime();
    let done = false;
    const finish = (cancelled: boolean): void => {
      if (done) return;
      done = true;
      dragLife.close();
      if (activeCancel === cancel) activeCancel = null;
      try {
        target.releasePointerCapture(pointer);
      } catch {
        // Il puntatore è già stato lasciato
      }
      onEnd(cancelled);
    };
    // Un altro dito che si posa o si alza non tocca il gesto in corso.
    const mine = (run: (ev: PointerEvent) => void) => (ev: PointerEvent): void => {
      if (ev.pointerId === pointer) run(ev);
    };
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
      target.setPointerCapture(pointer);
    } catch {
      // Ambienti di prova
    }
    dragLife.listen(target, "pointermove", mine(onMove));
    dragLife.listen(target, "pointerup", mine(() => finish(false)));
    dragLife.listen(target, "pointercancel", mine(() => finish(true)));
    dragLife.listen(window, "keydown", onKey, { capture: true });
    return cancel;
  };

  return {
    state,
    annotations: state.annotations,
    live: state.els.live,
    life,
    pageAtEvent,
    pointOn,
    busy: () => activeCancel !== null,
    drag,
    draft,
    commit,
  };
}
