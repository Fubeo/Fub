// Strato testo selezionabile delle pagine PDF (T11).
// Portato da `PLAN-ui/src/pdf-view.js` (righe 315-352): gli span si posano in punti
// sulle pagine ferme visibili e `.pdv-eoc` impedisce che la selezione scappi nel vuoto tra le righe.
import type { Lifetime } from "../../ui/lifetime";
import { PDV_FAM, pdvMeas } from "./measure";
import type { PdfPageRec, PdfViewState } from "./state";

let selWatchRefs = 0;
let selWatchStop: (() => void) | null = null;

function installSelectionGuard(): () => void {
  selWatchRefs += 1;
  if (!selWatchStop && typeof document !== "undefined") {
    let down = false;
    let prev: Range | null = null;

    const home = (layer: Element): void => {
      const eoc = layer.querySelector<HTMLElement>(":scope > .pdv-eoc");
      if (eoc) {
        layer.append(eoc);
        eoc.style.userSelect = "";
      }
      layer.removeAttribute("data-sel");
    };
    const homeAll = (): void => {
      for (const layer of document.querySelectorAll(".pdv-text[data-sel]")) home(layer);
    };

    const onDown = (): void => {
      down = true;
    };
    const onUp = (): void => {
      down = false;
      homeAll();
    };
    const onBlur = (): void => {
      down = false;
      homeAll();
    };
    const onKeyUp = (): void => {
      if (!down) homeAll();
    };
    const onSelectionChange = (): void => {
      const sel = document.getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed) {
        homeAll();
        prev = null;
        return;
      }
      const range = sel.getRangeAt(0);
      for (const layer of document.querySelectorAll(".pdv-text")) {
        if (range.intersectsNode(layer)) layer.setAttribute("data-sel", "");
        else if (layer.hasAttribute("data-sel")) home(layer);
      }
      const start =
        prev !== null &&
        (range.compareBoundaryPoints(Range.END_TO_END, prev) === 0 ||
          range.compareBoundaryPoints(Range.START_TO_END, prev) === 0);
      let node: Node | null = start ? range.startContainer : range.endContainer;
      if (node.nodeType === 3) node = node.parentNode;
      if (!start && range.endOffset === 0) {
        do {
          while (node && !node.previousSibling) node = node.parentNode;
          node = node ? node.previousSibling : null;
        } while (node && !node.childNodes.length);
      }
      const el = node instanceof HTMLElement ? node : null;
      const layer = el?.parentElement?.closest(".pdv-text") ?? null;
      const eoc = layer?.querySelector<HTMLElement>(":scope > .pdv-eoc") ?? null;
      if (eoc && el && el.parentElement === layer && el !== eoc) {
        eoc.style.userSelect = "text";
        layer?.insertBefore(eoc, start ? el : el.nextSibling);
      }
      prev = range.cloneRange();
    };

    document.addEventListener("pointerdown", onDown);
    document.addEventListener("pointerup", onUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("selectionchange", onSelectionChange);

    selWatchStop = () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerup", onUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    selWatchRefs -= 1;
    if (selWatchRefs <= 0 && selWatchStop) {
      selWatchStop();
      selWatchStop = null;
      selWatchRefs = 0;
    }
  };
}

function populatePageText(state: PdfViewState, rec: PdfPageRec): void {
  if (rec.txt || rec.dead) return;
  const layer = document.createElement("div");
  layer.className = "pdv-text";
  rec.txt = layer;
  rec.pt.append(layer);

  void state.doc.text(rec.i).then(
    (items) => {
      if (rec.dead || !state.on || rec.txt !== layer) return;
      const ctx = pdvMeas();
      const frag = document.createDocumentFragment();
      let currentFont = "";
      for (const it of items) {
        if (it.s) {
          const fam = PDV_FAM[(it.f as "m" | "s" | "r")] ?? "serif";
          const font = `${it.h.toFixed(2)}px/1 ${fam}`;
          let sx = 1;
          if (ctx) {
            if (font !== currentFont) {
              ctx.font = font;
              currentFont = font;
            }
            const mw = ctx.measureText(it.s).width;
            if (mw > 0 && it.w > 0) sx = it.w / mw;
          }
          const span = document.createElement("span");
          span.textContent = it.s;
          span.style.setProperty("left", `${it.x.toFixed(2)}px`);
          span.style.setProperty("top", `${it.y.toFixed(2)}px`);
          span.style.setProperty("font", font);
          const rot = it.a ? `rotate(${it.a.toFixed(4)}rad) ` : "";
          span.style.setProperty("transform", `${rot}scaleX(${sx.toFixed(4)})`);
          frag.append(span);
        }
        if (it.eol) {
          frag.append(document.createElement("br"));
        }
      }
      const eoc = document.createElement("div");
      eoc.className = "pdv-eoc";
      frag.append(eoc);
      layer.replaceChildren(frag);
    },
    () => {
      // Errore lettura testo: lascia strato vuoto senza bloccare la lettura
    },
  );
}

export function wireText(state: PdfViewState, life: Lifetime): void {
  life.add(installSelectionGuard());

  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const hydrateVisible = (): void => {
    if (!state.on || state.zooming || !state.laid) return;
    const st = state.els.scroll.scrollTop;
    const ch = state.ch || state.els.scroll.clientHeight || 600;
    for (const rec of state.pages.values()) {
      const box = state.layout.pages[rec.i];
      if (!box) continue;
      if (box.top > st + ch || box.top + box.height < st) continue;
      populatePageText(state, rec);
    }
  };

  const scheduleHydrate = (): void => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      hydrateVisible();
    }, 120);
  };

  const onScroll = (): void => scheduleHydrate();
  state.els.scroll.addEventListener("scroll", onScroll, { passive: true });
  life.add(() => {
    state.els.scroll.removeEventListener("scroll", onScroll);
    if (idleTimer !== null) clearTimeout(idleTimer);
  });

  life.add(state.onEvent("layout", hydrateVisible));
  life.add(state.onEvent("state", (st) => {
    if (st === "ready") hydrateVisible();
  }));

  hydrateVisible();
}
