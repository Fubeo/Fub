// L'intestazione e il piè di pagina (T25, da `dxHFAt`, `dxHFOn` e `dxHFOff` del prototipo): passandoci
// sopra si vede la cornice con il suo nome, un doppio clic ci porta a scrivere e il testo si sbiadisce;
// un clic fuori o Esc torna al testo. La selezione decide: un comando, un annullamento o una ricerca
// che la porta in un'intestazione apre lo stesso modo.
import { openLifetime } from "../../../ui/lifetime";
import { POINTER_PRIORITY, type Disposer, type DxPartContext } from "../context";
import { skipped } from "../engine/client";
import type { DocPageSize, DocStory } from "../engine/protocol";
import { bandBox, boxStyle, countClick, headerZoneAt, pointAt, visiblePages, type Click, type PagePoint } from "../geometry";
import { docStateText } from "./strings";

type Zone = "hdr" | "ftr";
const ZONES: readonly Zone[] = ["hdr", "ftr"];
const bandOf = (page: DocPageSize, zone: Zone) => (zone === "hdr" ? page.header : page.footer);

/** La posizione sta nell'intestazione o nel piè di pagina di una delle pagine (le note e i commenti sono parti anche loro). */
export function isBandStory(story: DocStory, pages: readonly DocPageSize[]): boolean {
  return story !== "body" && pages.some((page) => page.header.story === story.part || page.footer.story === story.part);
}

export function mountHeaderFooter(ctx: DxPartContext): Disposer {
  const layer = ctx.layers.content.querySelector<HTMLElement>(".dx-hfz");
  if (!layer) return () => {};
  const life = openLifetime();
  const stage = ctx.layers.stage;
  let click: Click | null = null;
  let hover: { readonly page: number; readonly zone: Zone } | null = null;
  let hoverAt: PointerEvent | null = null;
  let raf = 0;
  let drawn = "";
  /** Si sta tornando al testo: la selezione di prima non riapre l'intestazione. */
  let leaving = false;
  let layerOff: Disposer | null = null;
  /** Dove ha portato l'ultimo doppio clic, e se ci si è arrivati: i clic dopo sono dell'intestazione anche mentre si apre. */
  let entered: { readonly page: number; readonly zone: Zone; readonly opened: Promise<boolean>; opening: boolean } | null = null;

  const editable = (): boolean => {
    const s = ctx.state.get();
    return s.mode === "pagina" && !s.readonly && !s.broken;
  };
  const pages = (): readonly DocPageSize[] => ctx.pane.view().pages ?? [];
  const inBand = (): boolean => {
    const sel = ctx.pane.selection();
    return sel !== null && isBandStory(sel.focus.story, pages());
  };
  const warn = (error: unknown): void => console.warn("documenti: l'intestazione non si apre", error);
  const point = (e: { clientX: number; clientY: number }): PagePoint => {
    const view = ctx.pane.view();
    const r = stage.getBoundingClientRect();
    return pointAt(view, (e.clientX - r.left) / view.u, (e.clientY - r.top) / view.u);
  };

  const draw = (): void => {
    const view = ctx.pane.view();
    const all = pages();
    const many = new Set(all.map((page) => page.section)).size > 1;
    const editing = ctx.state.get().hf;
    const shown: { readonly page: number; readonly zone: Zone }[] = !editable()
      ? []
      : editing
        ? visiblePages(view, ctx.pane.scroller.scrollTop - stage.offsetTop, ctx.pane.scroller.clientHeight, all.length).flatMap((page) => ZONES.map((zone) => ({ page, zone })))
        : hover
          ? [hover]
          : [];
    const tags = shown.flatMap(({ page, zone }) => {
      const size = all[page];
      if (!size) return [];
      const [y0, y1] = bandBox(bandOf(size, zone));
      const [, right, , left] = size.margins;
      const text = [
        docStateText(zone === "hdr" ? "header" : "footer"),
        ...(many ? [docStateText("section", { n: size.section + 1 })] : []),
        ...(editing ? [] : [docStateText("editHint")]),
      ].join(" · ");
      return [{ zone, text, style: boxStyle(view, { page, x: left - 8, y: y0, w: size.widthPt - left - right + 16, h: y1 - y0 }) }];
    });
    const key = JSON.stringify([editing, tags]);
    if (key === drawn) return;
    drawn = key;
    layer.replaceChildren(...tags.map(({ zone, text, style }) => {
      const frame = document.createElement("div");
      frame.className = "dx-r dx-hf";
      frame.dataset.k = zone;
      if (editing) frame.dataset.on = "";
      frame.style.cssText = style;
      const label = document.createElement("span");
      label.textContent = text;
      frame.append(label);
      return frame;
    }));
  };
  const redraw = (): void => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (hoverAt) {
        const at = point(hoverAt);
        const zone = editable() && ctx.state.get().tool === null && !ctx.state.get().hf ? headerZoneAt(ctx.pane.view(), at) : null;
        hover = zone ? { page: at.page, zone } : null;
      } else {
        hover = null;
      }
      draw();
    });
  };

  const done = (command: Promise<unknown>): Promise<boolean> =>
    command.then(() => true, (error: unknown) => {
      if (!skipped(error)) warn(error);
      return false;
    });
  /** Il cursore nell'intestazione sotto il punto, e con `unit` la parola o il paragrafo; solo se `opened`. */
  const place = (at: PagePoint, opened: Promise<boolean>, unit?: "select.word" | "select.paragraph"): void => {
    const extra = { page: at.page };
    const placed = done(ctx.doc.cmd("caret.set", undefined, {
      ...extra,
      onlyIf: opened,
      async decide() {
        const pos = await ctx.doc.hit(at.page, at.x, at.y, true);
        return pos && { pos };
      },
    }));
    if (unit) void done(ctx.doc.cmd(unit, undefined, { ...extra, onlyIf: placed }));
  };
  /** Porta a scrivere nell'intestazione o nel piè di pagina sotto il punto, e prende la parola o il posto. */
  const enter = (at: PagePoint, zone: Zone, word: boolean): void => {
    // Tutti in fila subito: ciò che si scrive dopo il doppio clic va nell'intestazione, al posto preso.
    const opened = done(
      ctx.doc.cmd(zone === "hdr" ? "insert.editHeader" : "insert.editFooter", { page: at.page }, { page: at.page }).then(() => ctx.state.set({ hf: true })),
    );
    const now = { page: at.page, zone, opened, opening: true };
    entered = now;
    void opened.then(() => (now.opening = false));
    place(at, opened, word ? "select.word" : undefined);
  };
  const leave = (): void => {
    // Anche da una casella dell'intestazione, che non è la sua fascia.
    const sel = ctx.pane.selection();
    if (leaving || sel === null || sel.focus.story === "body") return;
    leaving = true;
    void ctx.doc.cmd("insert.closeHeader").catch(warn).finally(() => {
      leaving = false;
      sync();
    });
  };
  /** Il modo segue la selezione. */
  const sync = (): void => {
    const sel = ctx.pane.selection();
    if (sel && !leaving) {
      if (sel.focus.story === "body") ctx.state.set({ hf: false });
      else if (editable() && inBand()) ctx.state.set({ hf: true });
    }
    draw();
  };

  const down = (e: PointerEvent): boolean => {
    const s = ctx.state.get();
    if (s.tool !== null || e.pointerType === "touch" || !editable()) return false;
    click = countClick(click, e);
    const at = point(e);
    const zone = headerZoneAt(ctx.pane.view(), at);
    const size = pages()[at.page];
    // Un altro clic dove ha portato il doppio: il terzo prende il paragrafo, uno da solo mette il cursore.
    // Finché l'intestazione si apre, il testo cercherebbe il punto nel corpo.
    if (entered && e.button === 0 && zone === entered.zone && at.page === entered.page && (click.n > 2 || (entered.opening && !e.shiftKey))) {
      ctx.layers.ime.focus({ preventScroll: true });
      place(at, entered.opened, click.n > 2 ? "select.paragraph" : click.n === 2 ? "select.word" : undefined);
      return true;
    }
    if (click.n < 2) entered = null;
    if (s.hf) {
      if (!zone || !size) {
        // Un clic fuori torna al testo, e il testo mette il cursore dove si è cliccato.
        ctx.state.set({ hf: false });
        return false;
      }
      // L'altra parte di una pagina che non ce l'ha ancora: un clic la comincia.
      if (e.button !== 0 || bandOf(size, zone).story !== null) return false;
      ctx.layers.ime.focus({ preventScroll: true });
      enter(at, zone, false);
      return true;
    }
    if (e.button !== 0 || e.shiftKey || click.n !== 2 || !zone) return false;
    ctx.layers.ime.focus({ preventScroll: true });
    enter(at, zone, true);
    return true;
  };

  life.add(ctx.pointer.claim(POINTER_PRIORITY.header, down));
  life.add(ctx.pane.subscribe(sync));
  life.add(ctx.state.subscribe((state, previous) => {
    if (state.hf !== previous.hf) {
      ctx.painter.setWriting(state.hf ? "header" : "body");
      layerOff?.();
      layerOff = state.hf ? ctx.keys.push({ close: () => ctx.state.set({ hf: false }) }) : null;
      hover = null;
      if (!state.hf) leave();
    }
    draw();
  }));
  life.listen(stage, "pointermove", (e) => {
    hoverAt = (e as PointerEvent).buttons ? null : (e as PointerEvent);
    redraw();
  });
  life.listen(stage, "pointerleave", () => {
    hoverAt = null;
    redraw();
  });
  life.listen(ctx.pane.scroller, "scroll", redraw);
  life.add(() => {
    layerOff?.();
    cancelAnimationFrame(raf);
    layer.replaceChildren();
  });
  return () => life.close();
}
