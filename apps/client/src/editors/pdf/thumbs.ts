// Colonna virtuale delle miniature del PDF (T9).
// Portata da `PLAN-ui/src/pdf-view.js` (righe 411-452).
import { api } from "../../host/ipc";
import { t } from "../../i18n/strings";
import { motionLevel } from "../../moto/level";
import { openVaultRoot, vaultArg } from "../../state/store";
import type { Lifetime } from "../../ui/lifetime";
import type { PdfTileHandle } from "./doc";
import { PDV } from "./layout";
import type { PdfViewState } from "./state";

export const THUMB_OVERSCAN_PX = 200;
export const THUMB_MAX_RATIO = 1.6;
export const THUMB_PRIORITY = 2;
export const THUMB_STATE_KEY = "pdf.miniature";

export interface ThumbSlot {
  readonly index: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PdfThumbsHandle {
  isOpen(): boolean;
  setOpen(on: boolean): void;
  sync(): void;
}

interface LiveThumb {
  readonly el: HTMLButtonElement;
  readonly canvas: HTMLCanvasElement;
  handle: PdfTileHandle | null;
}

const THUMB_CHROME_Y = 30;

/// Calcola le posizioni verticali e le dimensioni (clampate a `THUMB_MAX_RATIO`) di tutte le miniature.
export function computeThumbSlots(pages: readonly (readonly [number, number])[]): {
  readonly slots: readonly ThumbSlot[];
  readonly totalHeight: number;
} {
  const slots: ThumbSlot[] = [];
  let y = 10;
  for (let i = 0; i < pages.length; i++) {
    const [w, h] = pages[i] ?? [595, 842];
    const safeW = w > 0 ? w : 1;
    const safeH = h > 0 ? h : 1;
    const height = Math.round(PDV.THUMB * Math.min(THUMB_MAX_RATIO, safeH / safeW));
    const width = Math.min(PDV.THUMB, Math.max(1, Math.round((height * safeW) / safeH)));
    slots.push({ index: i, top: y, width, height });
    y += height + THUMB_CHROME_Y;
  }
  return { slots, totalHeight: y + 4 };
}

function transferBitmap(canvas: HTMLCanvasElement, bmp: ImageBitmap): void {
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("bitmaprenderer");
  if (ctx) {
    ctx.transferFromImageBitmap(bmp);
    return;
  }
  const ctx2d = canvas.getContext("2d");
  if (ctx2d) ctx2d.drawImage(bmp, 0, 0);
  bmp.close();
}

export function wireThumbs(state: PdfViewState, life: Lifetime): PdfThumbsHandle {
  const { root, thumbs, tsc, tsp } = state.els;
  const toggleBtn = root.querySelector<HTMLButtonElement>('[data-pdv="thumbs"]');
  const live = new Map<number, LiveThumb>();
  let slots: readonly ThumbSlot[] = [];
  let open = false;
  let disposed = false;
  /// Una scelta fatta mentre la lettura di quella salvata era in volo.
  let chosen = false;
  const vault = openVaultRoot();

  const freeThumb = (item: LiveThumb): void => {
    if (item.handle) {
      item.handle.cancel();
      item.handle = null;
    }
    item.canvas.width = 0;
    item.canvas.height = 0;
    item.el.remove();
  };

  const clearAll = (): void => {
    for (const item of live.values()) freeThumb(item);
    live.clear();
  };

  const sync = (): void => {
    if (disposed || !state.on || !open || slots.length === 0) return;
    const st = tsc.scrollTop;
    const hh = tsc.clientHeight || 600;
    const minTop = st - THUMB_OVERSCAN_PX;
    const maxBot = st + hh + THUMB_OVERSCAN_PX;

    let a = 0;
    let b = slots.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (slots[m]!.top <= minTop) a = m;
      else b = m - 1;
    }
    let z = a;
    while (z < slots.length - 1 && slots[z + 1]!.top < maxBot) z += 1;

    for (const [idx, item] of live) {
      if (idx < a || idx > z) {
        freeThumb(item);
        live.delete(idx);
      }
    }

    const tone = state.tone;
    for (let i = a; i <= z; i++) {
      if (live.has(i)) continue;
      const slot = slots[i]!;
      const pageSize = state.doc.pages[i] ?? [595, 842];
      const pw = pageSize[0] > 0 ? pageSize[0] : 1;

      const el = document.createElement("button");
      el.type = "button";
      el.className = "pdv-th";
      el.dataset.pdvGo = String(i);
      el.style.setProperty("top", `${slot.top}px`);
      el.setAttribute("aria-label", t("media.pdf.page_number", { page: i + 1 }));
      if (i === state.cur) el.setAttribute("aria-current", "true");

      const canvas = document.createElement("canvas");
      canvas.style.setProperty("width", `${slot.width}px`);
      canvas.style.setProperty("height", `${slot.height}px`);
      const num = document.createElement("span");
      num.textContent = String(i + 1);
      el.append(canvas, num);

      const bw = Math.max(1, Math.round(slot.width * state.q));
      const bh = Math.max(1, Math.round(slot.height * state.q));
      const item: LiveThumb = { el, canvas, handle: null };
      const handle = state.doc.tile(
        {
          index: i,
          scale: bw / pw,
          x: 0,
          y: 0,
          w: bw,
          h: bh,
          night: tone.night ?? undefined,
        },
        THUMB_PRIORITY,
      );
      item.handle = handle;
      live.set(i, item);
      tsp.append(el);

      void handle.promise.then(
        (bmp) => {
          item.handle = null;
          if (!bmp) return;
          if (disposed || !open || live.get(i) !== item) {
            bmp.close();
            return;
          }
          transferBitmap(canvas, bmp);
          el.dataset.ok = "";
        },
        () => {
          item.handle = null;
        },
      );
    }
  };

  const syncCurrent = (jump = false): void => {
    if (!open || slots.length === 0) return;
    for (const [idx, item] of live) {
      if (idx === state.cur) item.el.setAttribute("aria-current", "true");
      else item.el.removeAttribute("aria-current");
    }
    const slot = slots[state.cur];
    if (!slot) return;
    const top = slot.top;
    const bot = top + slot.height + THUMB_CHROME_Y;
    const st = tsc.scrollTop;
    const hh = tsc.clientHeight || 600;
    if (jump || top < st + 6 || bot > st + hh - 6) {
      const targetTop = Math.max(0, top - (hh - (bot - top)) / 2);
      tsc.scrollTo({ top: targetTop, behavior: jump || motionLevel() === "reduced" ? "auto" : "smooth" });
    }
  };

  const rebuildLayout = (): void => {
    if (!open || state.doc.state !== "ready") return;
    const computed = computeThumbSlots(state.doc.pages);
    slots = computed.slots;
    tsp.style.setProperty("height", `${computed.totalHeight}px`);
    clearAll();
    sync();
    syncCurrent(true);
  };

  const setOpen = (next: boolean): void => {
    if (disposed) return;
    chosen = true;
    open = next;
    thumbs.hidden = !open;
    toggleBtn?.setAttribute("aria-pressed", String(open));
    void api.setViewState(THUMB_STATE_KEY, open ? "1" : "0", ...vaultArg(vault)).catch(() => {});
    if (!open) {
      clearAll();
      return;
    }
    rebuildLayout();
  };

  // Toggle dal pulsante del vassoio
  const onToggleClick = (): void => {
    if (state.doc.state !== "ready") return;
    setOpen(!open);
  };
  toggleBtn?.addEventListener("click", onToggleClick);
  life.add(() => toggleBtn?.removeEventListener("click", onToggleClick));

  // Scorrimento colonna miniature
  const onTscScroll = (): void => sync();
  tsc.addEventListener("scroll", onTscScroll, { passive: true });
  life.add(() => tsc.removeEventListener("scroll", onTscScroll));

  // Eventi dalla vista: pagina corrente, tono carta, stato documento
  life.add(state.onEvent("page", () => syncCurrent(false)));
  life.add(
    state.onEvent("words", () => {
      for (const [i, item] of live) item.el.setAttribute("aria-label", t("media.pdf.page_number", { page: i + 1 }));
    }),
  );
  life.add(
    state.onEvent("tone", () => {
      if (!open) return;
      clearAll();
      sync();
    }),
  );
  life.add(
    state.onEvent("state", (st) => {
      if (st === "ready" && open) rebuildLayout();
    }),
  );

  // Ripristina stato salvato (se presente)
  void api
    .viewState(THUMB_STATE_KEY, ...vaultArg(vault))
    .then((saved) => {
      if (disposed || chosen) return;
      if (saved === "1" && !open) {
        open = true;
        thumbs.hidden = false;
        toggleBtn?.setAttribute("aria-pressed", "true");
        if (state.doc.state === "ready") rebuildLayout();
      }
    })
    .catch(() => {});

  life.add(() => {
    disposed = true;
    clearAll();
  });

  return {
    isOpen: () => open,
    setOpen,
    sync,
  };
}
