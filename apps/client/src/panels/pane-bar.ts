// La barra di scorrimento sul bordo destro della carta (`piano/cornice-finestra`, T6).
// Trasposta da `PLAN-ui/src/panes.js` (`paneBar`, righe 19–41) e `frame.css` (155–161):
// segue lo scroller della superficie attiva del riquadro, si trascina col puntatore,
// accende `data-live` mentre scorre e `data-drag` mentre la si prende, e sparisce
// per le superfici senza scroller (tela, disegno) o col foglio più corto della finestra.
import { openLifetime, type Lifetime } from "../ui/lifetime";

export interface PaneBar {
  readonly element: HTMLElement;
  /** Collega la barra a uno scroller, oppure `null` se la superficie non scorre. */
  bind(scroller: HTMLElement | null): void;
  /** Ricalcola la posizione e la lunghezza della tacca. */
  refresh(): void;
  /** Ferma osservatori, timer e ascoltatori e rimuove il nodo. */
  dispose(): void;
}

const QUIET_MS = 900;
const MIN_THUMB_PX = 28;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/// Trova lo scroller verticale della superficie attualmente visibile dentro
/// `contentEl`, o `null` per superfici che gestiscono il proprio piano (tela,
/// disegno, grafico) o quando non c'è contenuto scorrevole.
export function findPaneScroller(contentEl: HTMLElement): HTMLElement | null {
  if (contentEl.querySelector(".canvas-surface, .spatial-surface, .graph-surface")) return null;
  const candidates = [
    ".pane-preview:not([hidden])",
    ".cm-scroller",
    ".rich-scroll",
    ".pane-editor:not([hidden])",
  ];
  for (const selector of candidates) {
    const el = contentEl.querySelector<HTMLElement>(selector);
    if (!el || el.hidden) continue;
    const view = el.ownerDocument.defaultView;
    const overflowY = view && typeof view.getComputedStyle === "function"
      ? view.getComputedStyle(el).overflowY
      : "";
    if (selector === ".cm-scroller" || selector === ".pane-preview:not([hidden])" || selector === ".rich-scroll"
      || overflowY === "auto" || overflowY === "scroll") {
      return el;
    }
  }
  return null;
}

export function createPaneBar(paneEl: HTMLElement, lifetime?: Lifetime): PaneBar {
  const el = document.createElement("i");
  el.className = "pane-bar";
  el.setAttribute("aria-hidden", "true");
  el.hidden = true;
  const thumb = document.createElement("i");
  el.append(thumb);
  paneEl.append(el);

  const life = openLifetime();
  lifetime?.add(() => dispose());

  let sc: HTMLElement | null = null;
  let raf = 0;
  let quietTimer: number | undefined;
  let disposed = false;
  let dragLife: Lifetime | null = null;

  const ownerWindow = paneEl.ownerDocument.defaultView ?? window;

  const draw = (): void => {
    raf = 0;
    if (disposed) return;
    if (!sc || !sc.isConnected) {
      el.hidden = true;
      return;
    }
    const ch = sc.clientHeight;
    const sh = sc.scrollHeight;
    if (ch <= 0 || sh <= ch + 1) {
      el.hidden = true;
      return;
    }
    const top = sc.getBoundingClientRect().top - paneEl.getBoundingClientRect().top + 4;
    const track = Math.max(MIN_THUMB_PX, ch - 8);
    const h = Math.max(MIN_THUMB_PX, Math.round((track * ch) / sh));
    const travel = Math.max(0, track - h);
    const ratio = clamp(sc.scrollTop / (sh - ch), 0, 1);
    el.hidden = false;
    el.style.top = `${top}px`;
    el.style.height = `${track}px`;
    thumb.style.height = `${h}px`;
    thumb.style.transform = `translateY(${(travel * ratio).toFixed(1)}px)`;
  };

  const ask = (): void => {
    if (disposed || raf) return;
    if (typeof ownerWindow.requestAnimationFrame === "function") {
      raf = ownerWindow.requestAnimationFrame(draw);
    } else {
      draw();
    }
  };

  const onScroll = (): void => {
    ask();
    el.dataset.live = "";
    if (quietTimer !== undefined) ownerWindow.clearTimeout(quietTimer);
    quietTimer = ownerWindow.setTimeout(() => {
      quietTimer = undefined;
      delete el.dataset.live;
    }, QUIET_MS);
  };

  const ResizeObs = (ownerWindow as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
  const ro = ResizeObs ? new ResizeObs(ask) : null;
  let scrollerLife: Lifetime | null = null;

  life.listen(el, "pointerdown", (event: PointerEvent) => {
    if (event.button !== 0 || !sc) return;
    event.preventDefault();
    event.stopPropagation();
    const span = sc.scrollHeight - sc.clientHeight;
    if (span <= 0) return;
    const trackRect = el.getBoundingClientRect();
    const thumbRect = thumb.getBoundingClientRect();
    const room = Math.max(1, trackRect.height - thumbRect.height);
    if (event.target !== thumb) {
      sc.scrollTop = span * clamp((event.clientY - trackRect.top - thumbRect.height / 2) / room, 0, 1);
      draw();
    }
    const grab = event.clientY - thumb.getBoundingClientRect().top;
    el.setPointerCapture?.(event.pointerId);
    el.dataset.drag = "";
    dragLife?.close();
    const activeDrag = openLifetime();
    dragLife = activeDrag;
    const stopDrag = (): void => {
      activeDrag.close();
      if (dragLife === activeDrag) dragLife = null;
      delete el.dataset.drag;
    };
    activeDrag.listen(el, "pointermove", (ev: PointerEvent) => {
      if (!sc) return;
      const curSpan = sc.scrollHeight - sc.clientHeight;
      if (curSpan <= 0) return;
      sc.scrollTop = curSpan * clamp((ev.clientY - trackRect.top - grab) / room, 0, 1);
      draw();
    });
    activeDrag.listen(el, "pointerup", stopDrag);
    activeDrag.listen(el, "pointercancel", stopDrag);
  });

  const bind = (next: HTMLElement | null): void => {
    if (disposed || next === sc) {
      if (!disposed) ask();
      return;
    }
    if (sc) {
      delete sc.dataset.paneBarHost;
    }
    scrollerLife?.close();
    scrollerLife = null;
    ro?.disconnect();
    sc = next;
    if (sc) {
      sc.dataset.paneBarHost = "";
      scrollerLife = openLifetime();
      scrollerLife.listen(sc, "scroll", onScroll, { passive: true });
      ro?.observe(sc);
      for (const child of sc.children) ro?.observe(child);
    } else {
      el.hidden = true;
    }
    draw();
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    if (raf) ownerWindow.cancelAnimationFrame?.(raf);
    raf = 0;
    if (quietTimer !== undefined) ownerWindow.clearTimeout(quietTimer);
    quietTimer = undefined;
    if (sc) delete sc.dataset.paneBarHost;
    sc = null;
    scrollerLife?.close();
    scrollerLife = null;
    dragLife?.close();
    dragLife = null;
    ro?.disconnect();
    life.close();
    el.remove();
  };

  return { element: el, bind, refresh: draw, dispose };
}
