// Vista nuova del PDF: albero DOM, stati, colonna delle pagine, tastiera di scorrimento (T5).
// Portata da `PLAN-ui/src/pdf-view.js` (righe 54-137, 525-551).
import { onLanguage, t } from "../../i18n/strings";
import { motionLevel } from "../../moto/level";
import { iconEl } from "../../ui/icons";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { setAstuccioMode, wireAstuccio } from "./astuccio";
import { wireBar } from "./bar";
import type { PdfAnnotationSession } from "./annotation-session";
import type { PdfDoc } from "./doc";
import { PDF_PT } from "./doc";
import { wireFind } from "./find";
import { usePdfIcons } from "./icons";
import { anchorAt, PDV } from "./layout";
import { renderPageMarks } from "./marks";
import { wireOutline } from "./outline";
import { clearAllPages, goToPage, layoutView, retonePages, syncPages } from "./pages";
import { wirePaper } from "./paper";
import { showLocked } from "./password";
import {
  createViewBus,
  DEFAULT_TONE,
  EMPTY_LAYOUT,
  type PdfModeId,
  type PdfViewElements,
  type PdfViewState,
} from "./state";
import { wireText } from "./text";
import { wireThumbs } from "./thumbs";
import { wireZoom } from "./zoom";

export interface PdfViewOptions {
  readonly title: string;
  readonly documentId: string;
  readonly doc: PdfDoc;
  readonly annotations: PdfAnnotationSession | null;
  readonly openExternal: (() => void) | null;
  readonly retry: () => void;
  readonly initialPage?: number | null;
}

export interface PdfViewHandle {
  readonly state: PdfViewState;
  setMode(mode: PdfModeId): void;
  showPage(page1Based: number): void;
  setDoc(doc: PdfDoc): void;
  focus(): void;
  destroy(): void;
}

function makeBtn(
  action: string,
  iconName: string | null,
  extraClass = "",
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = extraClass ? `gb ${extraClass}` : "gb";
  btn.dataset.pdv = action;
  if (iconName) {
    const svg = iconEl(iconName);
    if (svg) btn.append(svg);
  }
  return btn;
}

function makeSep(): HTMLElement {
  const sep = document.createElement("i");
  sep.className = "gsep";
  sep.setAttribute("aria-hidden", "true");
  return sep;
}

/// I nomi delle parti fisse, nella lingua corrente: alla nascita e quando cambia.
function nameParts(els: PdfViewElements, title: string): void {
  const names: Readonly<Record<string, string>> = {
    thumbs: t("pdf.thumbs.toggle"),
    prev: t("pdf.find.prev"),
    next: t("pdf.find.next"),
    out: t("pdf.zoom.out"),
    zoom: t("pdf.zoom.label"),
    in: t("pdf.zoom.in"),
  };
  for (const btn of els.bar.querySelectorAll<HTMLElement>("[data-pdv]")) {
    const name = names[btn.dataset.pdv ?? ""];
    if (name !== undefined) btn.setAttribute("aria-label", name);
  }
  els.bar.setAttribute("aria-label", t("pdf.bar.label"));
  els.pgIn.setAttribute("aria-label", t("media.pdf.page_number", { page: "" }).trim());
  els.findIn.placeholder = t("pdf.find.placeholder");
  els.findIn.setAttribute("aria-label", t("pdf.find.label"));
  els.scroll.setAttribute("aria-label", `${title}: ${t("pdf.bar.label")}`);
}

function buildDom(title: string): PdfViewElements {
  const root = document.createElement("div");
  root.className = "pdv";
  root.dataset.mode = "visualizzazione";

  // Vassoio superiore (`.gbar.pdv-bar`)
  const bar = document.createElement("div");
  bar.className = "gbar pdv-bar";
  bar.setAttribute("role", "toolbar");

  const thumbsBtn = makeBtn("thumbs", "pdf-thumbs");
  thumbsBtn.setAttribute("aria-pressed", "false");

  const pgLabel = document.createElement("label");
  pgLabel.className = "pdv-pg";
  const pgIn = document.createElement("input");
  pgIn.inputMode = "numeric";
  pgIn.autocomplete = "off";
  pgIn.spellcheck = false;
  pgIn.value = "1";
  const pgTotal = document.createElement("span");
  pgTotal.textContent = "/ –";
  pgLabel.append(pgIn, pgTotal);

  const findLabel = document.createElement("label");
  findLabel.className = "gfilter pdv-find";
  const findIn = document.createElement("input");
  findIn.autocomplete = "off";
  findIn.spellcheck = false;
  const hitsEl = document.createElement("span");
  hitsEl.className = "pdv-hits";
  hitsEl.hidden = true;
  const searchSvg = iconEl("search");
  if (searchSvg) findLabel.append(searchSvg);
  findLabel.append(findIn, hitsEl);

  const prevBtn = makeBtn("prev", "pdf-caret-up", "pdv-fb");
  prevBtn.hidden = true;
  const nextBtn = makeBtn("next", "caret-down", "pdv-fb");
  nextBtn.hidden = true;

  const grow = document.createElement("span");
  grow.className = "grow";

  const outBtn = makeBtn("out", "minus");
  const zoomBtn = makeBtn("zoom", null, "pdv-zoom");
  zoomBtn.setAttribute("aria-haspopup", "dialog");
  zoomBtn.setAttribute("aria-expanded", "false");
  zoomBtn.textContent = "100 %";
  const inBtn = makeBtn("in", "plus");

  bar.append(
    thumbsBtn,
    makeSep(),
    pgLabel,
    makeSep(),
    findLabel,
    prevBtn,
    nextBtn,
    grow,
    outBtn,
    zoomBtn,
    inBtn,
  );

  // Corpo (`.pdv-body`): miniature + palco
  const body = document.createElement("div");
  body.className = "pdv-body";

  const thumbs = document.createElement("div");
  thumbs.className = "pdv-thumbs";
  thumbs.hidden = true;
  const tsc = document.createElement("div");
  tsc.className = "pdv-tsc";
  tsc.tabIndex = -1;
  const tsp = document.createElement("div");
  tsp.className = "pdv-tsp";
  tsc.append(tsp);
  thumbs.append(tsc);

  const stage = document.createElement("div");
  stage.className = "pdv-stage";

  const scroll = document.createElement("div");
  scroll.className = "pdv-scroll";
  scroll.tabIndex = 0;
  // Una fermata del Tab (le frecce scorrono le pagine) dice cos'è: una
  // regione col nome del documento (`nameParts`).
  scroll.setAttribute("role", "region");
  const space = document.createElement("div");
  space.className = "pdv-space";
  scroll.append(space);

  const live = document.createElement("canvas");
  live.className = "pdv-live ink-live";

  const hbar = document.createElement("div");
  hbar.className = "pdv-hbar";
  hbar.hidden = true;
  hbar.append(document.createElement("i"));

  const stateEl = document.createElement("div");
  stateEl.className = "pdv-state";
  stateEl.setAttribute("role", "status");
  stateEl.hidden = true;

  stage.append(scroll, live, hbar, stateEl);
  body.append(thumbs, stage);
  root.append(bar, body);

  const els: PdfViewElements = {
    root,
    bar,
    body,
    thumbs,
    tsc,
    tsp,
    stage,
    scroll,
    space,
    live,
    hbar,
    stateEl,
    pgIn,
    pgTotal,
    findIn,
    hitsEl,
    zoomBtn,
  };
  nameParts(els, title);
  return els;
}

/// La scatola di attesa, password o errore sopra le pagine; vuota quando il PDF è pronto.
function paintStateBox(state: PdfViewState): void {
  const doc = state.doc;
  const box = state.els.stateEl;
  box.hidden = doc.state === "ready";
  box.dataset.state = doc.state;

  if (doc.state === "loading") {
    box.replaceChildren();
    const wrap = document.createElement("div");
    wrap.className = "pdv-wait";
    wrap.setAttribute("aria-busy", "true");
    wrap.append(document.createElement("i"));
    const span = document.createElement("span");
    span.textContent = t("pdf.state.loading");
    wrap.append(span);
    box.append(wrap);
  } else if (doc.state === "password") {
    showLocked(state, box);
  } else if (doc.state === "failed") {
    box.replaceChildren();
    const card = document.createElement("div");
    card.className = "pdv-fail";

    const title = document.createElement("b");
    title.textContent = t("pdf.state.failed");
    card.append(title);

    const reason = document.createElement("span");
    reason.textContent = t(doc.damaged ? "pdf.state.damaged" : "pdf.state.failed_hint");
    card.append(reason);

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "pbtn";
    retryBtn.dataset.pdv = "retry";
    retryBtn.textContent = t("pdf.state.retry");
    card.append(retryBtn);

    if (state.openExternal) {
      const extBtn = document.createElement("button");
      extBtn.type = "button";
      extBtn.className = "pbtn";
      extBtn.dataset.pdv = "external";
      extBtn.textContent = t("media.open_external");
      card.append(extBtn);
    }

    box.append(card);
  } else {
    box.replaceChildren();
  }
}

function renderStateOverlay(state: PdfViewState): void {
  const doc = state.doc;
  paintStateBox(state);
  if (doc.state === "ready") {
    state.els.pgTotal.textContent = `/ ${doc.pageCount}`;
    state.els.pgIn.style.width = `${Math.max(2, String(doc.pageCount).length) + 1.2}ch`;
    layoutView(state);
  }

  const disabled = doc.state !== "ready";
  for (const el of state.els.bar.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input")) {
    el.disabled = disabled;
  }
  state.emit("state", doc.state);
}

function handleScrollKey(state: PdfViewState, e: KeyboardEvent): void {
  if (e.defaultPrevented || state.doc.state !== "ready") return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const target = e.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
    return;
  }
  // Su un pulsante della barra Spazio e Invio lo premono, non scorrono.
  if (target?.closest("button, select, a[href]")) return;

  const scroll = state.els.scroll;

  if (e.key === "Home" || e.key === "End") {
    // Un salto, non uno scorrimento: attraversare centinaia di pagine le
    // farebbe disegnare tutte.
    e.preventDefault();
    scroll.scrollTo({ top: e.key === "Home" ? 0 : Math.max(0, state.layout.totalHeight - state.ch), behavior: "auto" });
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    goToPage(state, Math.max(1, state.cur));
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    goToPage(state, Math.min(state.doc.pageCount, state.cur + 2));
  } else if (target !== scroll && !target?.closest('[role="menu"]') && ["ArrowUp", "ArrowDown", "PageUp", "PageDown", " "].includes(e.key)) {
    // Col fuoco sulle pagine scorre il browser da sé; da altrove nella vista si scorre e il fuoco ci va.
    e.preventDefault();
    const page = e.key === "PageUp" || e.key === "PageDown" || e.key === " ";
    const up = e.key === "ArrowUp" || e.key === "PageUp" || (e.key === " " && e.shiftKey);
    const step = page ? state.ch * 0.88 : 56;
    scroll.scrollBy({ top: up ? -step : step, behavior: page && motionLevel() !== "reduced" ? "smooth" : "auto" });
    scroll.focus({ preventScroll: true });
  }
}

function childLifetime(parent: Lifetime): Lifetime {
  const child = openLifetime();
  parent.add(() => child.close());
  return child;
}

export function mountPdfView(parent: HTMLElement, options: PdfViewOptions): PdfViewHandle {
  const life = openLifetime();
  life.add(usePdfIcons());

  const els = buildDom(options.title);
  const bus = createViewBus();

  const state: PdfViewState = {
    title: options.title,
    documentId: options.documentId,
    doc: options.doc,
    els,
    annotations: options.annotations,
    openExternal: options.openExternal,
    retry: options.retry,
    mode: "view",
    fit: "auto",
    requestedZoom: PDF_PT,
    zoom: PDF_PT,
    layout: EMPTY_LAYOUT,
    cw: 0,
    ch: 0,
    dpr: 1,
    q: 1,
    cur: 0,
    on: true,
    laid: false,
    keep:
      options.initialPage && options.initialPage > 1
        ? { page: options.initialPage - 1, rx: 0, ry: 0 }
        : null,
    zooming: false,
    tone: DEFAULT_TONE,
    pages: new Map(),
    parked: new Map(),
    ...bus,
  };

  parent.replaceChildren(els.root);

  // Ascolti del documento (con sostituzione su reload/retry).
  let docStop: (() => void) | null = null;
  const attachDoc = (doc: PdfDoc): void => {
    docStop?.();
    state.doc = doc;
    docStop = doc.subscribe((ev) => {
      if (!state.on) return;
      if (ev === "state") {
        renderStateOverlay(state);
      } else if (ev === "sizes") {
        const keep = state.laid
          ? anchorAt(state.layout, els.scroll.scrollLeft, els.scroll.scrollTop, state.cw / 2, 0, state.cw)
          : state.keep;
        clearAllPages(state);
        if (state.doc.state === "ready") layoutView(state, keep);
      }
    });
    renderStateOverlay(state);
  };
  life.add(() => {
    docStop?.();
    docStop = null;
  });

  // Scorrimento con rAF + pausa 120 ms
  let raf = 0;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const onScroll = (): void => {
    if (!raf) {
      raf = requestAnimationFrame(() => {
        raf = 0;
        syncPages(state);
      });
    }
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      syncPages(state);
    }, 120);
  };
  els.scroll.addEventListener("scroll", onScroll, { passive: true });
  life.add(() => {
    els.scroll.removeEventListener("scroll", onScroll);
    if (raf) cancelAnimationFrame(raf);
    if (idleTimer !== null) clearTimeout(idleTimer);
  });

  // ResizeObserver sul contenitore dello scorrimento
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      if (state.on && state.doc.state === "ready") layoutView(state);
    });
    ro.observe(els.scroll);
    life.add(() => ro.disconnect());
  }

  // Riprova / Apri con un'altra app
  const onClick = (e: MouseEvent): void => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-pdv]");
    if (!btn) return;
    if (btn.dataset.pdv === "retry") {
      state.retry();
    } else if (btn.dataset.pdv === "external") {
      state.openExternal?.();
    }
  };
  els.root.addEventListener("click", onClick);
  life.add(() => els.root.removeEventListener("click", onClick));

  // Tastiera di scorrimento (dopo che le parti specifiche hanno avuto modo di chiamare preventDefault)
  const onKeyDown = (e: KeyboardEvent): void => handleScrollKey(state, e);
  els.root.addEventListener("keydown", onKeyDown);
  life.add(() => els.root.removeEventListener("keydown", onKeyDown));

  // Annotazioni: ridisegna su cambio store o cambio carta
  if (state.annotations) {
    const onAnn = (): void => {
      for (const rec of state.pages.values()) renderPageMarks(state, rec);
      for (const rec of state.parked.values()) rec.stale = true;
      state.emit("ann", null);
    };
    life.add(state.annotations.store.subscribe(onAnn));
  }
  life.add(
    state.onEvent("tone", () => {
      retonePages(state);
    }),
  );

  // Collega i pezzi modulari (stub riempiti da T6-T11, T15, T19)
  wireBar(state, childLifetime(life));
  wireZoom(state, childLifetime(life));
  wireThumbs(state, childLifetime(life));
  wireFind(state, childLifetime(life));
  wireText(state, childLifetime(life));
  wirePaper(state, childLifetime(life));
  wireAstuccio(state, childLifetime(life));
  wireOutline(state, childLifetime(life));

  attachDoc(options.doc);

  // La lingua cambia a PDF aperto: le parole già in vista si riscrivono, senza rifare le pagine.
  life.add(
    onLanguage(() => {
      nameParts(els, state.title);
      if (state.doc.state !== "ready") {
        const held = els.stateEl.querySelector<HTMLElement>(":focus")?.dataset.pdv;
        paintStateBox(state);
        if (held !== undefined) els.stateEl.querySelector<HTMLElement>(`[data-pdv="${held}"]`)?.focus({ preventScroll: true });
      }
      for (const note of els.space.querySelectorAll(".pdk-n")) note.setAttribute("aria-label", t("pen_case.tool.note"));
      for (const rec of state.parked.values()) rec.stale = true;
      state.emit("words", null);
    }),
  );

  return {
    state,
    setMode(mode: PdfModeId): void {
      if (state.mode === mode) return;
      state.mode = mode;
      els.root.dataset.mode = mode === "edit" ? "modifica" : "visualizzazione";
      setAstuccioMode(state, mode);
      state.emit("mode", mode);
    },
    showPage(page1Based: number): void {
      goToPage(state, page1Based);
    },
    setDoc(doc: PdfDoc): void {
      // Il documento riletto torna al punto in cui si era.
      if (state.laid) {
        state.keep = anchorAt(state.layout, els.scroll.scrollLeft, els.scroll.scrollTop, state.cw / 2, 0, state.cw);
      }
      clearAllPages(state);
      state.laid = false;
      attachDoc(doc);
    },
    focus(): void {
      els.scroll.focus({ preventScroll: true });
    },
    destroy(): void {
      if (!state.on) return;
      state.on = false;
      clearAllPages(state);
      life.close();
      els.root.remove();
    },
  };
}

export { PDV };
