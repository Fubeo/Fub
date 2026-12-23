// L'intestazione e il piè di pagina (T25, da `dxHFAt`, `dxHFOn` e `dxHFOff` del prototipo): passandoci
// sopra si vede la cornice con il suo nome, un doppio clic ci porta a scrivere e il testo si sbiadisce;
// un clic fuori o Esc torna al testo. La selezione decide: un comando, un annullamento o una ricerca
// che la porta in un'intestazione apre lo stesso modo.
import { openLifetime } from "../../../ui/lifetime";
import { POINTER_PRIORITY, type Disposer, type DxPartContext } from "../context";
import { skipped } from "../engine/client";
import type { DocPageSize, DocSelection, DocStory } from "../engine/protocol";
import { bandBox, boxStyle, countClick, headerZoneAt, pointAt, visiblePages, type Click, type PagePoint } from "../geometry";
import { boxShowing } from "../object-at";
import { docStateText } from "./strings";

type Zone = "hdr" | "ftr";
const ZONES: readonly Zone[] = ["hdr", "ftr"];
const bandOf = (page: DocPageSize, zone: Zone) => (zone === "hdr" ? page.header : page.footer);

/** Quanto sta fermo il puntatore, in millisecondi, prima di chiedere al motore che cosa c'è sotto. */
export const HOVER_MS = 80;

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
  let rest: ReturnType<typeof setTimeout> | undefined;
  /** L'ultima domanda su ciò che c'è sotto il puntatore: una risposta vecchia non vale. */
  let looked = 0;
  let drawn = "";
  /** Si sta tornando al testo: la selezione di prima non riapre l'intestazione. */
  let leaving = false;
  let layerOff: Disposer | null = null;
  /** I doppi clic che la stanno aprendo, ancora in fila. */
  let opening = 0;
  /** Il modo cambia perché la selezione è già altrove: non c'è da tornare al testo. */
  let following = false;
  /** Di chi è la storia dell'ultima casella o nota del cursore, chiesto al motore; `hf` vuoto finché non risponde. */
  let host: { readonly key: string; hf: boolean | null } | null = null;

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
      look();
      draw();
    });
  };
  /**
   * La cornice invita al doppio clic: si mostra solo dove quello apre, non sopra del testo della pagina. Lo dice
   * il motore, una volta, quando il puntatore si ferma; intanto resta com'è, finché non cambia fascia.
   */
  const look = (): void => {
    clearTimeout(rest);
    const mine = (looked += 1);
    const s = ctx.state.get();
    const at = hoverAt && point(hoverAt);
    const zone = at && editable() && s.tool === null && !s.hf ? headerZoneAt(ctx.pane.view(), at) : null;
    if (!at || !zone) {
      hover = null;
      return;
    }
    if (hover?.page !== at.page || hover.zone !== zone) hover = null;
    rest = setTimeout(() => {
      ctx.doc.seen(at.page, at.x, at.y).then((text) => {
        if (mine !== looked || ctx.signal.aborted) return;
        hover = text === null ? { page: at.page, zone } : null;
        draw();
      }, () => {});
    }, HOVER_MS);
  };

  /** Se sotto il punto, mentre si scrive l'intestazione, c'è una sua casella: può stare anche fuori dalla fascia. */
  const onHeaderBox = async (at: PagePoint): Promise<boolean> => {
    const pos = await ctx.doc.hit(at.page, at.x, at.y, true);
    return pos !== null && !isBandStory(pos.story, pages());
  };
  const refused = (error: unknown): void => {
    if (!skipped(error)) warn(error);
  };
  /**
   * Porta a scrivere nell'intestazione o nel piè di pagina sotto il punto. Se è il caso lo dice il turno: un
   * doppio clic (`twice`) la apre dove del testo della pagina non se ne vede; aperta, un clic comincia la parte
   * che manca. In fila subito: il clic, che poi va al testo, trova dove scrivere.
   */
  const enter = (at: PagePoint, zone: Zone, twice: boolean): void => {
    const params = { page: at.page };
    opening += 1;
    ctx.doc.cmd(zone === "hdr" ? "insert.editHeader" : "insert.editFooter", undefined, {
      ...params,
      async decide() {
        if (!ctx.state.get().hf) return twice && (await ctx.doc.seen(at.page, at.x, at.y)) === null ? params : null;
        const size = pages()[at.page];
        return size && bandOf(size, zone).story === null && !(await onHeaderBox(at)) ? params : null;
      },
    }).then(() => ctx.state.set({ hf: true }), refused).finally(() => {
      opening -= 1;
      sync();
    });
  };
  const leave = (): void => {
    // Anche da una casella dell'intestazione, che non è la sua fascia.
    const sel = ctx.pane.selection();
    if (following || leaving || sel === null || sel.focus.story === "body") return;
    leaving = true;
    void ctx.doc.cmd("insert.closeHeader").catch(warn).finally(() => {
      leaving = false;
      sync();
    });
  };
  /** Il modo cambia senza spostare il cursore, che è già dove deve stare. */
  const follow = (hf: boolean): void => {
    following = true;
    ctx.state.set({ hf });
    following = false;
  };
  /** Un clic fuori torna al testo, se al suo turno si scrive ancora l'intestazione e lì non c'è una sua casella. */
  const leaveAt = (at: PagePoint): void => {
    ctx.doc.cmd("insert.closeHeader", undefined, {
      decide: async () => (ctx.state.get().hf && !(await onHeaderBox(at)) ? {} : null),
    }).then(() => follow(false), refused);
  };
  /** Se una casella o una nota sta nell'intestazione: lo sa il motore, una domanda per storia. */
  const hostOf = (sel: DocSelection): boolean | null => {
    const { story } = sel.focus;
    // Il numero di una casella tolta può passare a un'altra: il nome no.
    const key = sel.storyName ?? JSON.stringify(story);
    if (host?.key === key) return host.hf;
    const caret = ctx.pane.caret()?.caret;
    if (!caret) return null;
    const mine = (host = { key, hf: null as boolean | null });
    const ask = async (): Promise<boolean> => {
      const box = await boxShowing(ctx, caret.page, story);
      if (box) return box.hf;
      // Dentro un'altra casella: l'intestazione la trova solo fra le sue.
      const pos = await ctx.doc.hit(caret.page, caret.x, caret.top + caret.height / 2, true);
      return pos !== null && JSON.stringify(pos.story) === JSON.stringify(story);
    };
    ask().then((hf) => {
      mine.hf = hf;
      if (host === mine && !ctx.signal.aborted) sync();
    }, () => {
      if (host === mine) host = null;
    });
    return null;
  };
  /** Il modo segue la selezione. */
  const sync = (): void => {
    const sel = ctx.pane.selection();
    if (sel && !leaving) {
      if (sel.focus.story === "body") follow(false);
      else if (inBand()) {
        if (editable()) follow(true);
      } else if (opening === 0) {
        const hf = hostOf(sel);
        if (hf !== null && (!hf || editable())) follow(hf);
      }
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
    const writing = s.hf || opening > 0;
    // Il clic resta del testo, che al suo turno mette il cursore dove si scrive allora.
    if (!zone || !size) {
      if (writing) leaveAt(at);
    } else if (e.button === 0 && !e.shiftKey) {
      const missing = writing && bandOf(size, zone).story === null;
      if (click.n === 2 || (click.n === 1 && missing)) enter(at, zone, click.n === 2);
    }
    return false;
  };

  life.add(ctx.pointer.claim(POINTER_PRIORITY.header, down));
  life.add(ctx.pane.subscribe(sync));
  life.add(ctx.doc.subscribe((opened) => {
    // Riaperto, il documento può dare ad altre storie i nomi di prima; cambiato, i numeri.
    if (opened || ctx.pane.selection()?.storyName === undefined) host = null;
    // Sotto il puntatore fermo può esserci altro.
    if (hoverAt) redraw();
  }));
  life.add(ctx.state.subscribe((state, previous) => {
    if (state.hf !== previous.hf) {
      ctx.painter.setWriting(state.hf ? "header" : "body");
      layerOff?.();
      layerOff = state.hf ? ctx.keys.push({ place: true, close: () => ctx.state.set({ hf: false }) }) : null;
      hover = null;
      looked += 1;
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
    clearTimeout(rest);
    layer.replaceChildren();
  });
  return () => life.close();
}
