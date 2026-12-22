// Il puntatore sul testo (T24, da `dxClicks`, `dxDown` e `dxHover` del prototipo): un clic mette il
// cursore, due prendono la parola, tre il paragrafo, il Maiuscolo estende; trascinando si sceglie, a
// parole o paragrafi interi se si è cominciato con un doppio o triplo clic, e vicino ai bordi la carta
// scorre. Ctrl e un clic seguono il link sotto il puntatore (`dxLinkGo`). Il dito resta fuori: il telefono
// avrà la sua forma (desktop soltanto, per ora).
import { DX_ATTR, type DxCursor } from "../attrs";
import { POINTER_PRIORITY, type Disposer, type DxCommandExtra, type DxPartContext } from "../context";
import { notify } from "../../../ui/notify";
import type { DocPos } from "../engine/protocol";
import { countClick, headerZoneAt, pointAt, type Click, type PagePoint } from "../geometry";
import { linkTarget } from "../links";
import type { DocLinkPort } from "../ports";
import { contains, sameStory } from "./selection";
import { inputText } from "./strings";

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** I tasti con cui un clic segue il link. */
const follows = (e: PointerEvent): boolean => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;

export function mountClicks(ctx: DxPartContext, links?: DocLinkPort): Disposer {
  const stage = ctx.layers.stage;
  const scroller = ctx.pane.scroller;
  let click: Click | null = null;
  let stopDrag: (() => void) | null = null;
  // Ogni pressione chiude i passi di quella prima, anche quelli ancora in volo.
  let press = 0;

  const point = (e: { clientX: number; clientY: number }): PagePoint => {
    const view = ctx.pane.view();
    const r = stage.getBoundingClientRect();
    return pointAt(view, (e.clientX - r.left) / view.u, (e.clientY - r.top) / view.u);
  };
  /** Il posto sotto il puntatore, in ciò che si scrive: il testo, o l'intestazione e il piè di pagina di quella pagina. */
  const hit = async (e: { clientX: number; clientY: number }): Promise<{ readonly pos: DocPos; readonly page?: number } | null> => {
    const p = point(e);
    const header = ctx.state.get().hf;
    const pos = await ctx.doc.hit(p.page, p.x, p.y, header);
    return pos && (header ? { pos, page: p.page } : { pos });
  };
  const at = (page: number | undefined): DxCommandExtra | undefined => (page === undefined ? undefined : { page });
  const focus = (): void => ctx.layers.ime.focus({ preventScroll: true });
  const warn = (error: unknown): void => console.warn("documenti: la scelta col puntatore non è riuscita", error);

  /** L'indirizzo del link disegnato sotto `p`, dov'è il testo `pos`: il posto più vicino può essere un link anche a lato della riga. */
  const linkAt = async (p: PagePoint, pos: DocPos): Promise<string | null> => {
    const { link } = await ctx.doc.state([], { anchor: pos, focus: pos });
    if (!link) return null;
    const { rects } = await ctx.doc.caret({ anchor: link.start, focus: link.end });
    // Un'intestazione è la stessa su più pagine: la pagina non conta.
    const header = ctx.state.get().hf;
    const over = rects.some((r) => (header || r.page === p.page) && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
    return over ? link.url : null;
  };
  /** Segue un link: una nota si apre accanto (e nasce, se non c'è), una pagina va al browser. */
  const go = async (url: string, port: DocLinkPort): Promise<void> => {
    const target = linkTarget(url);
    if (!target) notify(inputText("linkRefused", { url }), "guasto");
    else if (target.kind === "web") port.openWeb(target.url);
    else if (target.kind === "note" && (await port.openNote(target.link, ctx.file.id()))) notify(inputText("noteBorn", { name: target.link.page }));
  };

  /**
   * Il trascinamento: parte subito, perché il puntatore va catturato dentro
   * il gesto; i passi aspettano che il clic abbia messo il cursore (`first`),
   * e con un'unità partono dalla parola o dal paragrafo che ha preso.
   */
  const drag = (e: PointerEvent, clicks: number, unit: "word" | "paragraph" | null, first: Promise<{ readonly start: DocPos; readonly end: DocPos } | null>): void => {
    const mine = press;
    let last = e;
    let moved = false;
    let raf = 0;
    let auto = 0;
    let busy = false;
    let again = false;
    let released = false;
    let from: { readonly start: DocPos; readonly end: DocPos } | null | undefined;
    /** Rilasciato, e col motore in pari: la scelta è quella (`text:picked`). */
    const settle = (): void => {
      if (!released || !from || busy || mine !== press) return;
      released = false;
      ctx.bus.emit("text:picked", { clicks });
    };
    const step = (): void => {
      raf = 0;
      // Un passo alla volta: un passo che arriva mentre l'altro è in volo si rifà alla fine, con l'ultimo punto.
      if (from === undefined || from === null || mine !== press) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      const range = from;
      void hit(last)
        .then((found) => {
          // Una scelta non passa dall'intestazione al piè di pagina, né al testo.
          if (!found || !sameStory(found.pos.story, range.start.story)) return;
          const { pos, page } = found;
          return unit ? ctx.doc.cmd("select.dragUnit", { unit, start: range.start, end: range.end, pos }, at(page)) : ctx.doc.cmd("caret.set", { pos, extend: true }, at(page));
        })
        .catch(warn)
        .finally(() => {
          busy = false;
          if (again) {
            again = false;
            step();
          } else settle();
        });
    };
    void first.then(
      (range) => {
        if (mine !== press) return;
        from = range;
        if (moved) step();
        settle();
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
    const up = (): void => {
      // L'ultimo tratto aspettava il fotogramma: rilasciando in fretta si perdeva.
      const pending = raf !== 0;
      stopDrag?.();
      released = true;
      if (pending) step();
      settle();
    };
    const cancel = (): void => stopDrag?.();
    stopDrag = () => {
      stopDrag = null;
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerup", up);
      stage.removeEventListener("pointercancel", cancel);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(auto);
      if (stage.hasPointerCapture?.(e.pointerId)) stage.releasePointerCapture(e.pointerId);
    };
    stage.setPointerCapture?.(e.pointerId);
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", cancel);
    auto = requestAnimationFrame(tick);
  };

  const down = (e: PointerEvent): boolean => {
    const s = ctx.state.get();
    if (s.tool !== null || e.pointerType === "touch") return false;
    press += 1;
    click = countClick(click, e);
    const clicks = click.n;
    if (e.button === 2) {
      // Il menu del clic destro agisce dove si è cliccato, se non è dentro ciò che è scelto.
      focus();
      void hit(e)
        .then((found) => (found && !contains(ctx.pane.selection(), found.pos) ? ctx.doc.cmd("caret.set", { pos: found.pos }, at(found.page)) : undefined))
        .catch(warn);
      return false;
    }
    if (e.button !== 0) return false;
    focus();
    stopDrag?.();
    const unit = e.shiftKey ? null : clicks === 2 ? "word" : clicks >= 3 ? "paragraph" : null;
    const spot = point(e);
    const first = hit(e).then(async (found) => {
      if (!found) return null;
      const url = links && follows(e) ? await linkAt(spot, found.pos) : null;
      if (url !== null) {
        go(url, links!).catch((error: unknown) => {
          console.warn("documenti: il link non si apre", error);
          notify(inputText("linkFailed"), "guasto");
        });
        return null;
      }
      const extra = at(found.page);
      await ctx.doc.cmd("caret.set", { pos: found.pos, extend: e.shiftKey }, extra);
      if (unit) await ctx.doc.cmd(unit === "word" ? "select.word" : "select.paragraph", undefined, extra);
      const sel = ctx.pane.selection();
      return sel ? { start: sel.anchor, end: sel.focus } : null;
    });
    first.catch(warn);
    drag(e, clicks, unit, first);
    return true;
  };

  const show = (cur: DxCursor): void => {
    if (stage.dataset[DX_ATTR.cur] !== cur) stage.dataset[DX_ATTR.cur] = cur;
  };
  /** Con Ctrl premuto la mano sul link: una domanda alla volta al motore, e alla fine si rifà per l'ultimo posto. */
  let asking = false;
  const overLink = (e: PointerEvent, base: DxCursor): void => {
    if (asking) return;
    asking = true;
    const spot = point(e);
    hit(e)
      .then((found) => (found ? linkAt(spot, found.pos) : null))
      .catch(() => null)
      .then((url) => {
        asking = false;
        const now = hoverAt;
        if (!now || !follows(now) || stopDrag) return;
        show(url === null ? base : "pointer");
        if (now !== e) overLink(now, base);
      });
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
      // Il testo e le intestazioni: gli oggetti mettono la loro forma.
      const s = ctx.state.get();
      const cur: DxCursor = s.mode === "pagina" && !s.readonly && !s.hf && headerZoneAt(ctx.pane.view(), point(hoverAt)) ? "default" : "text";
      if (links && follows(hoverAt)) overLink(hoverAt, cur);
      else show(cur);
    });
  };

  const off = ctx.pointer.claim(POINTER_PRIORITY.text, down);
  stage.addEventListener("pointermove", onHover);
  return () => {
    off();
    press += 1;
    stopDrag?.();
    cancelAnimationFrame(hover);
    hoverAt = null;
    stage.removeEventListener("pointermove", onHover);
  };
}
