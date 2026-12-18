// Il puntatore sul testo (T24, da `dxClicks`, `dxDown` e `dxHover` del prototipo): un clic mette il
// cursore, due prendono la parola, tre il paragrafo, il Maiuscolo estende; trascinando si sceglie, a
// parole o paragrafi interi se si è cominciato con un doppio o triplo clic, e vicino ai bordi la carta
// scorre. Il dito resta fuori: il telefono avrà la sua forma (desktop soltanto, per ora).
import { DX_ATTR } from "../attrs";
import { POINTER_PRIORITY, type Disposer, type DxPartContext, type PaneView } from "../context";
import type { DocPos } from "../engine/protocol";
import { DX_GAP } from "../surface";
import { contains } from "./selection";

/** Un punto sulla carta: la pagina e dove, in punti dalla sua cima. */
export interface PagePoint {
  readonly page: number;
  readonly x: number;
  readonly y: number;
}

/** La pagina di un punto della carta continua: a metà dello spazio fra due pagine si passa alla seguente. */
export function pointAt(view: PaneView, x: number, y: number): PagePoint {
  let page = 0;
  while (page < view.tops.length - 1 && y > (view.tops[page] ?? 0) + (view.heights[page] ?? 0) + DX_GAP / 2) page++;
  return { page, x, y: y - (view.tops[page] ?? 0) };
}

interface Click {
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly b: number;
  readonly n: number;
}

/** I clic ravvicinati: `pointerdown` ha sempre `detail` 0, quindi si contano qui (500 ms, 5 px, stesso tasto). */
export function countClick(last: Click | null, e: { timeStamp: number; clientX: number; clientY: number; button: number }): Click {
  const near = last !== null && e.timeStamp - last.t < 500 && e.button === last.b && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 5;
  return { t: e.timeStamp, x: e.clientX, y: e.clientY, b: e.button, n: near ? last.n + 1 : 1 };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function mountClicks(ctx: DxPartContext): Disposer {
  const stage = ctx.layers.stage;
  const scroller = ctx.pane.scroller;
  let click: Click | null = null;
  let stopDrag: (() => void) | null = null;

  const point = (e: { clientX: number; clientY: number }): PagePoint => {
    const view = ctx.pane.view();
    const r = stage.getBoundingClientRect();
    return pointAt(view, (e.clientX - r.left) / view.u, (e.clientY - r.top) / view.u);
  };
  const hit = (e: { clientX: number; clientY: number }): Promise<DocPos | null> => {
    const p = point(e);
    return ctx.doc.hit(p.page, p.x, p.y);
  };
  const focus = (): void => ctx.layers.ime.focus({ preventScroll: true });
  const warn = (error: unknown): void => console.warn("documenti: la scelta col puntatore non è riuscita", error);

  /**
   * Il trascinamento: parte subito, perché il puntatore va catturato dentro
   * il gesto; i passi aspettano che il clic abbia messo il cursore (`first`),
   * e con un'unità partono dalla parola o dal paragrafo che ha preso.
   */
  const drag = (e: PointerEvent, unit: "word" | "paragraph" | null, first: Promise<{ readonly start: DocPos; readonly end: DocPos } | null>): void => {
    let last = e;
    let moved = false;
    let raf = 0;
    let auto = 0;
    let busy = false;
    let again = false;
    let from: { readonly start: DocPos; readonly end: DocPos } | null | undefined;
    const step = (): void => {
      raf = 0;
      // Un passo alla volta: un passo che arriva mentre l'altro è in volo si rifà alla fine, con l'ultimo punto.
      if (from === undefined || from === null) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      const range = from;
      void hit(last)
        .then((pos) => {
          if (!pos) return;
          return unit ? ctx.doc.cmd("select.dragUnit", { unit, start: range.start, end: range.end, pos }) : ctx.doc.cmd("caret.set", { pos, extend: true });
        })
        .catch(warn)
        .finally(() => {
          busy = false;
          if (again) {
            again = false;
            step();
          }
        });
    };
    void first.then(
      (range) => {
        if (!stopDrag) return;
        from = range;
        if (moved) step();
      },
      () => {
        from = null;
      },
    );
    const tick = (): void => {
      const r = scroller.getBoundingClientRect();
      const y = last.clientY;
      const v = y < r.top + 24 ? y - r.top - 24 : y > r.bottom - 24 ? y - r.bottom + 24 : 0;
      if (v) {
        scroller.scrollTop += clamp(v, -40, 40) * 0.6;
        moved = true;
        step();
      }
      auto = requestAnimationFrame(tick);
    };
    const move = (ev: PointerEvent): void => {
      last = ev;
      moved = true;
      if (!raf) raf = requestAnimationFrame(step);
    };
    const up = (): void => stopDrag?.();
    stopDrag = () => {
      stopDrag = null;
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerup", up);
      stage.removeEventListener("pointercancel", up);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(auto);
      if (stage.hasPointerCapture?.(e.pointerId)) stage.releasePointerCapture(e.pointerId);
    };
    stage.setPointerCapture?.(e.pointerId);
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", up);
    auto = requestAnimationFrame(tick);
  };

  const down = (e: PointerEvent): boolean => {
    const s = ctx.state.get();
    if (s.tool !== null || e.pointerType === "touch") return false;
    click = countClick(click, e);
    const clicks = click.n;
    if (e.button === 2) {
      // Il menu del clic destro agisce dove si è cliccato, se non è dentro ciò che è scelto.
      focus();
      void hit(e)
        .then((pos) => (pos && !contains(ctx.pane.selection(), pos) ? ctx.doc.cmd("caret.set", { pos }) : undefined))
        .catch(warn);
      return false;
    }
    if (e.button !== 0) return false;
    focus();
    stopDrag?.();
    const unit = e.shiftKey ? null : clicks === 2 ? "word" : clicks >= 3 ? "paragraph" : null;
    const first = hit(e).then(async (pos) => {
      if (!pos) return null;
      await ctx.doc.cmd("caret.set", { pos, extend: e.shiftKey });
      if (unit) await ctx.doc.cmd(unit === "word" ? "select.word" : "select.paragraph");
      const sel = ctx.pane.selection();
      return sel ? { start: sel.anchor, end: sel.focus } : null;
    });
    first.catch(warn);
    drag(e, unit, first);
    return true;
  };

  let hover = 0;
  let hoverAt: PointerEvent | null = null;
  const onHover = (e: PointerEvent): void => {
    if (e.buttons || stopDrag || ctx.state.get().tool !== null) return;
    hoverAt = e;
    if (hover) return;
    hover = requestAnimationFrame(() => {
      hover = 0;
      if (!hoverAt) return;
      // Per ora soltanto il testo: gli oggetti, le intestazioni e i collegamenti mettono la loro forma.
      if (stage.dataset[DX_ATTR.cur] !== "text") stage.dataset[DX_ATTR.cur] = "text";
    });
  };

  const off = ctx.pointer.claim(POINTER_PRIORITY.text, down);
  stage.addEventListener("pointermove", onHover);
  return () => {
    off();
    stopDrag?.();
    cancelAnimationFrame(hover);
    stage.removeEventListener("pointermove", onHover);
  };
}
