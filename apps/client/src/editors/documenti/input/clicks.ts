// Il puntatore sul testo (T24, da `dxClicks`, `dxDown` e `dxHover` del prototipo): un clic mette il
// cursore, due prendono la parola, tre il paragrafo, il Maiuscolo estende; trascinando si sceglie, a
// parole o paragrafi interi se si è cominciato con un doppio o triplo clic, e vicino ai bordi la carta
// scorre. Il clic va nel testo che si vede lì (il corpo, una casella, una nota); una scelta resta nella storia
// da cui è partita, anche col Maiuscolo. Ctrl e un clic seguono il link sotto il puntatore (`dxLinkGo`). Il dito resta fuori: il telefono
// avrà la sua forma (desktop soltanto, per ora).
import { DX_ATTR, type DxCursor } from "../attrs";
import { POINTER_PRIORITY, type Disposer, type DxPartContext, type DxTurn } from "../context";
import { notify } from "../../../ui/notify";
import { skipped } from "../engine/client";
import type { DocPos, DocStory } from "../engine/protocol";
import { countClick, headerZoneAt, pointAt, type Click, type PagePoint } from "../geometry";
import { linkTarget } from "../links";
import { boxShowing } from "../object-at";
import { inTurned } from "../objects/handles";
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
  /**
   * Il punto sotto il puntatore, in ciò che si scrive: il testo, o (`page`) l'intestazione e il piè di pagina
   * di quella pagina. Con `story` la lettera più vicina di quella storia, qualunque cosa le stia sopra.
   */
  const aim = (e: { clientX: number; clientY: number }) => {
    const p = point(e);
    // Si guarda al turno: un'intestazione che si sta aprendo o chiudendo allora ha finito.
    const header = (): boolean => ctx.state.get().hf;
    return {
      p,
      extra: { page: () => (header() ? p.page : undefined) },
      hit: (story?: DocStory): Promise<DocPos | null> => (story === undefined ? ctx.doc.hit(p.page, p.x, p.y, header()) : ctx.doc.hit(p.page, p.x, p.y, false, story)),
    };
  };
  const focus = (): void => ctx.layers.ime.focus({ preventScroll: true });
  const warn = (error: unknown): void => {
    if (!skipped(error)) console.warn("documenti: la scelta col puntatore non è riuscita", error);
  };

  /** L'indirizzo del link disegnato sotto `p`, dov'è il testo `pos`: il posto più vicino può essere un link anche a lato della riga. */
  const linkAt = async (p: PagePoint, pos: DocPos, state: DxTurn["state"]): Promise<string | null> => {
    const { link } = await state([], { anchor: pos, focus: pos });
    if (!link) return null;
    const { rects } = await ctx.doc.caret({ anchor: link.start, focus: link.end });
    // Un'intestazione è la stessa su più pagine: la pagina non conta.
    const header = ctx.state.get().hf;
    // In una casella ruotata il testo gira con lei; in un gruppo le caselle restano diritte.
    const box = await boxShowing(ctx, p.page, pos.story);
    const deg = box?.textBox ? box.deg : 0;
    const over = rects.some((r) => (header || r.page === p.page) && inTurned(r, deg, p));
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
   * il gesto; i passi vanno in fila dopo il clic che ha messo il cursore
   * (`first`), e con un'unità partono dalla parola o dal paragrafo che ha preso.
   */
  const drag = (e: PointerEvent, clicks: number, unit: "word" | "paragraph" | null, first: Promise<{ readonly start: DocPos; readonly end: DocPos } | null>): void => {
    const mine = press;
    let last = e;
    /** Un movimento non ancora mandato al motore. */
    let moved = false;
    let raf = 0;
    let auto = 0;
    /** Il clic, e i passi mandati e non ancora tornati. */
    let waiting = 1;
    let released = false;
    /** Il clic ha messo il cursore: non ha seguito un link, e sotto c'era del testo. */
    let placed = false;
    /** Rilasciato, e col motore in pari: la scelta è quella (`text:picked`). */
    const settle = (): void => {
      if (!released || !placed || waiting > 0 || mine !== press) return;
      released = false;
      ctx.bus.emit("text:picked", { clicks });
    };
    const step = (): void => {
      raf = 0;
      // Un passo alla volta: uno che arriva mentre l'altro è in volo si rifà alla fine, con l'ultimo punto. Al
      // rilascio invece prende subito il suo posto: un tasto premuto dopo trova la scelta intera.
      if (!moved || mine !== press || (waiting > 0 && !released)) return;
      moved = false;
      waiting += 1;
      const { extra, hit } = aim(last);
      ctx.doc
        .cmd(unit ? "select.dragUnit" : "caret.set", undefined, {
          ...extra,
          async decide() {
            const range = await first;
            // Una scelta non passa da una storia all'altra: sopra una casella o fuori da lei segue la sua.
            const pos = range && (await hit(range.start.story));
            if (!pos || !sameStory(pos.story, range.start.story)) return null;
            return unit ? { unit, start: range.start, end: range.end, pos } : { pos, extend: true };
          },
        })
        .catch(warn)
        .finally(arrived);
    };
    const arrived = (): void => {
      waiting -= 1;
      step();
      settle();
    };
    void first.then((range) => {
      placed = range !== null;
      arrived();
    });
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
      stopDrag?.();
      released = true;
      step();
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
      const { extra, hit } = aim(e);
      ctx.doc
        .cmd("caret.set", undefined, {
          ...extra,
          async decide() {
            const pos = await hit();
            return pos && !contains(ctx.pane.selection(), pos) ? { pos } : null;
          },
        })
        .catch(warn);
      return false;
    }
    if (e.button !== 0) return false;
    focus();
    stopDrag?.();
    const unit = e.shiftKey ? null : clicks === 2 ? "word" : clicks >= 3 ? "paragraph" : null;
    // In fila subito, e il punto si cerca al turno: un tasto premuto dopo il clic trova la scelta fatta.
    const { p, extra, hit } = aim(e);
    let last = ctx.doc.cmd("caret.set", undefined, {
      ...extra,
      async decide(turn) {
        // Un doppio clic nell'intestazione che non si è aperta non prende la parola più vicina del corpo.
        const s = ctx.state.get();
        if (unit && !s.hf && s.mode === "pagina" && !s.readonly && headerZoneAt(ctx.pane.view(), p) && !(await ctx.doc.seen(p.page, p.x, p.y))) return null;
        const pos = await hit();
        if (!pos) return null;
        const url = links && follows(e) ? await linkAt(p, pos, turn.state) : null;
        if (url === null) {
          const now = ctx.pane.selection();
          return { pos, extend: e.shiftKey && now !== null && sameStory(now.anchor.story, pos.story) };
        }
        go(url, links!).catch((error: unknown) => {
          console.warn("documenti: il link non si apre", error);
          notify(inputText("linkFailed"), "guasto");
        });
        return null;
      },
    });
    if (unit) {
      const onlyIf = last.then(() => true, (error: unknown) => (warn(error), false));
      last = ctx.doc.cmd(unit === "word" ? "select.word" : "select.paragraph", undefined, { ...extra, onlyIf });
    }
    const first = last.then(
      () => {
        const sel = ctx.pane.selection();
        return sel ? { start: sel.anchor, end: sel.focus } : null;
      },
      (error: unknown) => (warn(error), null),
    );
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
    const { p, hit } = aim(e);
    hit()
      .then((pos) => (pos ? linkAt(p, pos, (ids, of) => ctx.doc.state(ids, of)) : null))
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
