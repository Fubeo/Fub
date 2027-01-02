// Zoom del PDF e sua finestrella (T7).
// Portato da `PLAN-ui/src/pdf-view.js` (righe 139-145, 180-200, 453-513, 538-540).
import { api } from "../../host/ipc";
import { t } from "../../i18n/strings";
import { animate } from "../../moto/animate";
import { motionLevel } from "../../moto/level";
import { openVaultRoot, vaultArg } from "../../state/store";
import { iconEl } from "../../ui/icons";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { PDF_PT } from "./doc";
import { anchorAt, PDV, PDV_STEPS, resolveZoom, type PdfZoomFit } from "./layout";
import { layoutView, syncPages } from "./pages";
import type { PdfViewState } from "./state";

const PDV_TICKS: readonly number[] = [50, 100, 200, 400];
const PDV_FITS: readonly (readonly [PdfZoomFit, string, "pdf.zoom.auto" | "pdf.zoom.fit_width" | "pdf.zoom.fit_page"])[] = [
  ["auto", "pdf-fit-page", "pdf.zoom.auto"],
  ["width", "pdf-fit-width", "pdf.zoom.fit_width"],
  ["page", "pdf-fit-page", "pdf.zoom.fit_page"],
];
const SNAP_EPS = 0.014;
const ZOOM_STATE_PREFIX = "pdf.zoom:";
const ZOOM_SAVE_MS = 300;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function zoomToSlider(z: number): number {
  return clamp(Math.log(Math.max(PDV.MIN, z) / PDV.MIN) / Math.log(PDV.MAX / PDV.MIN), 0, 1);
}

export function sliderToZoom(pos: number): number {
  return PDV.MIN * Math.exp(clamp(pos, 0, 1) * Math.log(PDV.MAX / PDV.MIN));
}

function applyZoomNow(state: PdfViewState, z: number, sx: number, sy: number): void {
  if (!state.laid) return;
  const anc = anchorAt(
    state.layout,
    state.els.scroll.scrollLeft,
    state.els.scroll.scrollTop,
    sx,
    sy,
    state.cw || state.els.scroll.clientWidth || 800,
  );
  state.fit = "none";
  state.requestedZoom = clamp(z, PDV.MIN, PDV.MAX);
  layoutView(state, anc, { x: sx, y: sy });
}

/// Chi ricorda lo zoom di una vista: anche la lente dell'astuccio, che sta altrove, lo sceglie.
const REMEMBER = new WeakMap<PdfViewState, () => void>();

/// Esportato per lo strumento lente dell'astuccio (T19): ingrandisce intorno al punto `(sx, sy)`.
export function zoomTo(state: PdfViewState, z: number, sx?: number, sy?: number): void {
  const cx = sx ?? (state.cw || state.els.scroll.clientWidth || 800) / 2;
  const cy = sy ?? (state.ch || state.els.scroll.clientHeight || 600) / 2;
  applyZoomNow(state, z, cx, cy);
  REMEMBER.get(state)?.();
}

export function wireZoom(state: PdfViewState, life: Lifetime): void {
  const { root, scroll, zoomBtn } = state.els;
  const outBtn = root.querySelector<HTMLButtonElement>('[data-pdv="out"]');
  const inBtn = root.querySelector<HTMLButtonElement>('[data-pdv="in"]');

  let pop: HTMLDivElement | null = null;
  let popOutside: ((e: PointerEvent) => void) | null = null;
  let gestureTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  // Il vault di questa vista: la chiusura salva anche quando la finestra ne ha già un altro.
  const vault = openVaultRoot();
  const stateKey = `${ZOOM_STATE_PREFIX}${state.documentId}`;
  /// Uno zoom scelto mentre la lettura di quello salvato era in volo.
  let chosen = false;

  // Un gesto (rotella, cursore) cambia lo zoom a ogni passo: si salva quando
  // si ferma, non a ogni passo.
  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  const persistZoom = (): void => {
    chosen = true;
    if (persistTimer !== null) clearTimeout(persistTimer);
    persistTimer = setTimeout(saveZoom, ZOOM_SAVE_MS);
  };
  const saveZoom = (): void => {
    persistTimer = null;
    const payload = JSON.stringify({ fit: state.fit, z: +state.requestedZoom.toFixed(4) });
    void api.setViewState(stateKey, payload, ...vaultArg(vault)).catch(() => {});
  };
  REMEMBER.set(state, persistZoom);

  const markGesture = (): void => {
    state.zooming = true;
    if (gestureTimer !== null) clearTimeout(gestureTimer);
    gestureTimer = setTimeout(() => {
      gestureTimer = null;
      state.zooming = false;
      syncPages(state);
    }, 140);
  };

  const syncBar = (): void => {
    const pct = Math.round((state.zoom / PDF_PT) * 100);
    zoomBtn.textContent = `${pct} %`;
    if (outBtn) outBtn.disabled = state.doc.state !== "ready" || state.zoom <= PDV.MIN * 1.01;
    if (inBtn) inBtn.disabled = state.doc.state !== "ready" || state.zoom >= PDV.MAX * 0.99;
    syncPop();
  };

  const stepZoom = (dir: 1 | -1): void => {
    if (!state.laid || state.doc.state !== "ready") return;
    const pct = state.zoom / PDF_PT;
    const next =
      dir > 0
        ? PDV_STEPS.find((x) => x > pct * 1.02)
        : [...PDV_STEPS].reverse().find((x) => x < pct / 1.02);
    if (!next) return;
    markGesture();
    applyZoomNow(state, next * PDF_PT, state.cw / 2, state.ch / 2);
    persistZoom();
  };

  const setFit = (fit: PdfZoomFit): void => {
    if (!state.laid || state.doc.state !== "ready") return;
    state.fit = fit;
    const sizes = state.doc.pages.map(([w, h]) => ({ w, h }));
    state.requestedZoom = resolveZoom(sizes, state.requestedZoom, fit, state.cw, state.ch, state.cur);
    layoutView(state);
    persistZoom();
  };

  const syncPop = (): void => {
    if (!pop) return;
    const pos = zoomToSlider(state.zoom || PDF_PT);
    const pct = Math.round((state.zoom / PDF_PT) * 100);
    const track = pop.querySelector<HTMLElement>(".pdv-zk");
    const inp = pop.querySelector<HTMLInputElement>('input[type="range"]');
    track?.style.setProperty("--p", pos.toFixed(4));
    if (inp) {
      inp.value = String(Math.round(pos * 1000));
      inp.setAttribute("aria-valuetext", `${pct} %`);
    }
    for (const b of pop.querySelectorAll<HTMLButtonElement>("[data-zm]")) {
      b.setAttribute("aria-pressed", String(b.dataset.zm === state.fit));
    }
    for (const b of pop.querySelectorAll<HTMLButtonElement>("[data-zto]")) {
      b.toggleAttribute("data-on", Number(b.dataset.zto) === pct);
    }
  };

  let popLife: Lifetime | null = null;
  const closePop = (): void => {
    if (!pop) return;
    pop.remove();
    pop = null;
    popLife?.close();
    popLife = null;
    popOutside = null;
    zoomBtn.setAttribute("aria-expanded", "false");
  };

  const openPop = (kb: boolean): void => {
    if (pop) {
      closePop();
      return;
    }
    if (state.doc.state !== "ready") return;

    const el = document.createElement("div");
    el.className = "pdv-zp";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", t("pdf.zoom.label"));

    // Adattamenti (Automatico, Larghezza, Pagina)
    const fitRow = document.createElement("div");
    fitRow.className = "pdv-zr";
    fitRow.setAttribute("role", "group");
    fitRow.setAttribute("aria-label", t("pdf.zoom.label"));
    for (const [mode, iconName, labelKey] of PDV_FITS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pdv-zf";
      btn.dataset.zm = mode;
      btn.setAttribute("aria-label", t(labelKey));
      const svg = iconEl(iconName);
      if (svg) btn.append(svg);
      fitRow.append(btn);
    }

    // Cursore logaritmico e tacche
    const zk = document.createElement("div");
    zk.className = "pdv-zk";
    const zt = document.createElement("span");
    zt.className = "pdv-zt";
    for (const tick of PDV_TICKS) {
      const i = document.createElement("i");
      i.style.setProperty("--d", zoomToSlider((tick / 100) * PDF_PT).toFixed(4));
      if (tick === 100) i.className = "def";
      zt.append(i);
    }
    const range = document.createElement("input");
    range.type = "range";
    range.min = "0";
    range.max = "1000";
    range.step = "1";
    range.setAttribute("aria-label", t("pdf.zoom.label"));
    zt.append(range);
    zk.append(zt);

    for (const tick of PDV_TICKS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pdv-zl";
      b.dataset.zto = String(tick);
      b.style.setProperty("--d", zoomToSlider((tick / 100) * PDF_PT).toFixed(4));
      b.setAttribute("aria-label", `${tick} %`);
      b.tabIndex = -1;
      b.textContent = String(tick);
      zk.append(b);
    }

    el.append(fitRow, zk);
    pop = el;

    // Permette a T8 (paper.ts) di appendere le righe della carta prima della misura
    state.emit("zoompop", el);
    syncPop();
    root.append(el);

    const rootRect = root.getBoundingClientRect();
    const btnRect = zoomBtn.getBoundingClientRect();
    const w = el.offsetWidth || 200;
    const left = clamp(
      btnRect.left + btnRect.width / 2 - rootRect.left - w / 2,
      8,
      Math.max(8, (rootRect.width || state.cw || 800) - w - 8),
    );
    const top = Math.max(8, btnRect.bottom - rootRect.top + 6);
    el.style.setProperty("left", `${left}px`);
    el.style.setProperty("top", `${top}px`);
    zoomBtn.setAttribute("aria-expanded", "true");

    // Scende di 5 px con la molla Scatto (`pdvZoomPop` del simulatore, pdf-view.js 484).
    if (motionLevel() !== "reduced") animate(el, { from: { opacity: 0, y: -5, scale: 0.96 }, spring: "snap" });

    el.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>("button");
      if (!btn) return;
      if (btn.dataset.zm) {
        setFit(btn.dataset.zm as PdfZoomFit);
      } else if (btn.dataset.zto) {
        const pct = Number(btn.dataset.zto);
        if (Number.isFinite(pct) && pct > 0) {
          markGesture();
          applyZoomNow(state, (pct / 100) * PDF_PT, state.cw / 2, state.ch / 2);
          persistZoom();
        }
      }
    });

    el.addEventListener("input", (e) => {
      if ((e.target as HTMLInputElement).type !== "range") return;
      let pos = Number((e.target as HTMLInputElement).value) / 1000;
      for (const tick of PDV_TICKS) {
        const tp = zoomToSlider((tick / 100) * PDF_PT);
        if (Math.abs(pos - tp) < SNAP_EPS) {
          pos = tp;
          break;
        }
      }
      markGesture();
      applyZoomNow(state, sliderToZoom(pos), state.cw / 2, state.ch / 2);
      persistZoom();
    });

    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closePop();
        zoomBtn.focus({ preventScroll: true });
        return;
      }
      if ((e.target as HTMLInputElement).type === "range") {
        const dir: 1 | -1 | 0 =
          e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "PageUp"
            ? 1
            : e.key === "ArrowLeft" || e.key === "ArrowDown" || e.key === "PageDown"
              ? -1
              : 0;
        if (dir !== 0) {
          e.preventDefault();
          stepZoom(dir);
        }
      }
      e.stopPropagation();
    });

    popOutside = (e: PointerEvent) => {
      const node = e.target as Node | null;
      if (node && !el.contains(node) && !zoomBtn.contains(node)) closePop();
    };
    popLife = openLifetime();
    popLife.listen(window, "pointerdown", popOutside, { capture: true });

    if (kb) {
      const target = el.querySelector<HTMLElement>('[aria-pressed="true"]') ?? range;
      target.focus({ preventScroll: true });
    }
  };

  // Rotella con Ctrl (o pizzico trackpad) intorno al puntatore
  const onWheel = (e: WheelEvent): void => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    if (state.doc.state !== "ready" || !state.laid) return;
    const rect = scroll.getBoundingClientRect();
    const dy = clamp(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, -240, 240);
    markGesture();
    applyZoomNow(state, state.zoom * Math.exp(-dy * 0.0022), e.clientX - rect.left, e.clientY - rect.top);
    persistZoom();
  };
  scroll.addEventListener("wheel", onWheel, { passive: false });
  life.add(() => scroll.removeEventListener("wheel", onWheel));

  // Pulsanti del vassoio: -, %, +
  const onOutClick = (): void => stepZoom(-1);
  const onInClick = (): void => stepZoom(1);
  const onZoomClick = (e: MouseEvent): void => openPop(e.detail === 0);
  outBtn?.addEventListener("click", onOutClick);
  inBtn?.addEventListener("click", onInClick);
  zoomBtn.addEventListener("click", onZoomClick);
  life.add(() => {
    outBtn?.removeEventListener("click", onOutClick);
    inBtn?.removeEventListener("click", onInClick);
    zoomBtn.removeEventListener("click", onZoomClick);
  });

  // Tastiera: Ctrl +, Ctrl -, Ctrl 0
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || state.doc.state !== "ready") return;
    if (!e.ctrlKey && !e.metaKey) return;
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      stepZoom(1);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      stepZoom(-1);
    } else if (e.key === "0") {
      // Come nel simulatore: Ctrl 0 riporta al 100 %, non all'adattamento.
      e.preventDefault();
      markGesture();
      applyZoomNow(state, PDF_PT, state.cw / 2, state.ch / 2);
      persistZoom();
    }
  };
  root.addEventListener("keydown", onKeyDown);
  life.add(() => root.removeEventListener("keydown", onKeyDown));

  life.add(state.onEvent("zoom", syncBar));
  life.add(state.onEvent("state", syncBar));
  life.add(() => {
    disposed = true;
    REMEMBER.delete(state);
    closePop();
    if (gestureTimer !== null) clearTimeout(gestureTimer);
    if (persistTimer !== null) {
      clearTimeout(persistTimer);
      saveZoom();
    }
  });

  // Ripristina ultimo zoom salvato per documento, se nel frattempo non se n'è scelto uno
  void api
    .viewState(stateKey, ...vaultArg(vault))
    .then((raw) => {
      if (disposed || chosen || typeof raw !== "string") return;
      try {
        const parsed = JSON.parse(raw) as { fit?: PdfZoomFit; z?: number };
        if (parsed.fit === "auto" || parsed.fit === "width" || parsed.fit === "page" || parsed.fit === "none") {
          state.fit = parsed.fit;
        }
        if (typeof parsed.z === "number" && Number.isFinite(parsed.z) && parsed.z > 0) {
          state.requestedZoom = clamp(parsed.z, PDV.MIN, PDV.MAX);
        }
        if (state.laid && state.doc.state === "ready") layoutView(state);
      } catch {
        // Stato salvato non valido: ignora
      }
    })
    .catch(() => {});

  syncBar();
}
