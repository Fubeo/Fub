// Il vassoio del PDF: campo pagina, navigazione, barretta di scorrimento orizzontale (T6).
// Portato da `PLAN-ui/src/pdf-view.js` (righe 276-310, 514-524).
import { rovingToolbar } from "../../kit/toolbar-keys";
import { motionLevel } from "../../moto/level";
import type { Lifetime } from "../../ui/lifetime";
import { pageAt, PDV } from "./layout";
import { syncPages } from "./pages";
import type { PdfViewState } from "./state";

export interface PdfBarHandle {
  syncPage(): void;
  goToPage(page: number, opts?: { smooth?: boolean }): void;
  syncHbar(): void;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/// Converte il testo digitato nel campo pagina in un numero di pagina 1-based (`1..totalPages`),
/// oppure `null` se il testo non contiene un intero valido.
export function parsePageInput(raw: string, totalPages: number): number | null {
  if (totalPages <= 0) return null;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const n = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(n)) return null;
  return clamp(n, 1, totalPages);
}

export function wireBar(state: PdfViewState, life: Lifetime): PdfBarHandle {
  const { root, bar, scroll, hbar, pgIn } = state.els;
  const thumb = hbar.firstElementChild as HTMLElement | null;
  const roving = rovingToolbar(
    bar,
    {
      controls: () => [...bar.querySelectorAll<HTMLElement>("button, input")],
      onEscape: () => scroll.focus({ preventScroll: true }),
    },
    life,
  );
  roving.refresh();

  const updateGoButtons = (): void => {
    const n = state.doc.pageCount;
    for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-pdv-go="prev"], [data-pdv-go="next"]')) {
      const dir = btn.dataset.pdvGo;
      btn.disabled = state.doc.state !== "ready" || (dir === "prev" ? state.cur <= 0 : state.cur >= n - 1);
    }
  };

  const syncPage = (): void => {
    if (!state.laid || state.layout.pages.length === 0) return;
    const ch = state.ch || scroll.clientHeight || 600;
    const next = pageAt(state.layout, scroll.scrollTop + ch * 0.4);
    if (next !== state.cur) {
      state.cur = next;
      state.emit("page", next);
    }
    if (document.activeElement !== pgIn) {
      pgIn.value = String(state.cur + 1);
    }
    pgIn.style.setProperty("width", `${Math.max(2, String(state.doc.pageCount || 1).length) + 1.2}ch`);
    updateGoButtons();
  };

  const goToPage = (page: number, opts?: { smooth?: boolean }): void => {
    const n = state.doc.pageCount;
    if (!state.laid || n <= 0) return;
    const index = clamp(Math.floor(page) - 1, 0, n - 1);
    const box = state.layout.pages[index];
    if (!box) return;
    const ch = state.ch || scroll.clientHeight || 600;
    const maxTop = Math.max(0, state.layout.totalHeight - ch);
    const top = clamp(box.top - (index > 0 ? PDV.GAP : PDV.TOP), 0, maxTop);
    const allowSmooth = opts?.smooth !== false;
    const smooth = allowSmooth && motionLevel() !== "reduced" && Math.abs(top - scroll.scrollTop) < 3 * ch;
    // Niente `scrollTop` dopo: fermerebbe subito lo scorrimento morbido.
    scroll.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
    // Mentre scorre, la pagina corrente la dice lo scorrimento.
    if (smooth) return;
    if (state.cur !== index) {
      state.cur = index;
      state.emit("page", index);
    }
    if (document.activeElement !== pgIn) {
      pgIn.value = String(index + 1);
    }
    updateGoButtons();
    syncPages(state);
  };

  const syncHbar = (): void => {
    const cw = scroll.clientWidth || state.cw;
    const wide = Math.max(scroll.scrollWidth, state.layout.columnWidth);
    const over = wide > cw + 1;
    hbar.hidden = !over;
    if (!over || !thumb) return;
    const trackW = hbar.clientWidth || cw;
    const thumbW = Math.max(36, (trackW * cw) / wide);
    const maxScroll = Math.max(1, wide - cw);
    const ratio = clamp(scroll.scrollLeft / maxScroll, 0, 1);
    const x = (trackW - thumbW) * ratio;
    thumb.style.setProperty("width", `${thumbW}px`);
    thumb.style.setProperty("transform", `translateX(${x}px)`);
  };

  // Input pagina: focus, Enter, Escape, blur
  const onFocus = (): void => {
    pgIn.select();
  };
  const onBlur = (): void => {
    pgIn.value = String(state.cur + 1);
  };
  const onPgKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      const parsed = parsePageInput(pgIn.value, state.doc.pageCount);
      if (parsed !== null) {
        goToPage(parsed);
      } else {
        pgIn.value = String(state.cur + 1);
      }
      scroll.focus({ preventScroll: true });
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      pgIn.value = String(state.cur + 1);
      scroll.focus({ preventScroll: true });
    }
  };
  pgIn.addEventListener("focus", onFocus);
  pgIn.addEventListener("blur", onBlur);
  pgIn.addEventListener("keydown", onPgKeyDown);
  life.add(() => {
    pgIn.removeEventListener("focus", onFocus);
    pgIn.removeEventListener("blur", onBlur);
    pgIn.removeEventListener("keydown", onPgKeyDown);
  });

  // Pulsanti `data-pdv-go` (prev/next o indice pagina 0-based dalle miniature)
  const onClick = (e: MouseEvent): void => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-pdv-go]");
    if (!target || state.doc.state !== "ready") return;
    const raw = target.dataset.pdvGo ?? "";
    if (raw === "prev") {
      goToPage(state.cur);
    } else if (raw === "next") {
      goToPage(state.cur + 2);
    } else if (/^\d+$/.test(raw)) {
      goToPage(Number.parseInt(raw, 10) + 1, { smooth: false });
    }
  };
  root.addEventListener("click", onClick);
  life.add(() => root.removeEventListener("click", onClick));

  // Trascinamento della barretta orizzontale `.pdv-hbar`
  let activeDragStop: (() => void) | null = null;
  const onHbarDown = (e: PointerEvent): void => {
    if (e.button !== 0 || hbar.hidden) return;
    e.preventDefault();
    try {
      hbar.setPointerCapture(e.pointerId);
    } catch {
      // Ambienti di prova senza pointer capture nativo
    }
    hbar.dataset.drag = "";
    const x0 = e.clientX;
    const s0 = scroll.scrollLeft;
    const cw = scroll.clientWidth || state.cw;
    const wide = Math.max(scroll.scrollWidth, state.layout.columnWidth);
    const maxScroll = Math.max(0, wide - cw);
    const thumbW = thumb?.offsetWidth || Number.parseFloat(thumb?.style.width || "36") || 36;
    const trackSpan = Math.max(1, (hbar.clientWidth || cw) - thumbW);
    const factor = maxScroll / trackSpan;

    const onMove = (ev: PointerEvent): void => {
      scroll.scrollLeft = clamp(s0 + (ev.clientX - x0) * factor, 0, maxScroll);
      syncHbar();
    };
    const stop = (): void => {
      hbar.removeEventListener("pointermove", onMove);
      hbar.removeEventListener("pointerup", stop);
      hbar.removeEventListener("pointercancel", stop);
      delete hbar.dataset.drag;
      if (activeDragStop === stop) activeDragStop = null;
    };
    activeDragStop?.();
    activeDragStop = stop;
    hbar.addEventListener("pointermove", onMove);
    hbar.addEventListener("pointerup", stop);
    hbar.addEventListener("pointercancel", stop);
  };
  hbar.addEventListener("pointerdown", onHbarDown);
  life.add(() => {
    activeDragStop?.();
    hbar.removeEventListener("pointerdown", onHbarDown);
  });

  // Sincronizza con scorrimento, layout e stato
  const onScroll = (): void => {
    syncPage();
    syncHbar();
  };
  scroll.addEventListener("scroll", onScroll, { passive: true });
  life.add(() => scroll.removeEventListener("scroll", onScroll));
  life.add(state.onEvent("layout", syncHbar));
  life.add(state.onEvent("page", () => {
    if (document.activeElement !== pgIn) pgIn.value = String(state.cur + 1);
    updateGoButtons();
  }));
  life.add(state.onEvent("state", () => {
    syncPage();
    syncHbar();
    roving.refresh();
  }));
  life.add(state.onEvent("zoom", () => {
    roving.refresh();
  }));

  syncPage();
  syncHbar();

  return { syncPage, goToPage, syncHbar };
}
