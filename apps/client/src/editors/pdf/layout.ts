// Calcolo puro della colonna delle pagine di un PDF (portato da `PLAN-ui/src/pdf-view.js`, T4).
// Nessuna dipendenza dal DOM.
import { PDF_PT } from "./doc";

/// Costanti geometriche della vista PDF (uguali a `PLAN-ui/src/pdf-view.js`).
/// `OVER`: sugli schermi a densità 1 la pagina si disegna una volta e mezza più fitta,
/// o i tratti sottili del testo piccolo spariscono.
export const PDV = {
  GAP: 12,
  TOP: 14,
  BOTTOM: 72,
  SIDE: 20,
  MIN: 0.25 * PDF_PT,
  MAX: 6 * PDF_PT,
  BASE: 5e6,
  TILE: 1024,
  BUDGET: 40e6,
  THUMB: 104,
  HITS: 2000,
  OVER: 1.5,
} as const;

export const PDV_STEPS: readonly number[] = [
  0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6,
];

export const PDV_FAM: Readonly<Record<"m" | "s" | "r", string>> = {
  m: "ui-monospace, monospace",
  s: "sans-serif",
  r: "serif",
};

export type PdfZoomFit = "none" | "width" | "page" | "auto";

export interface PdfPageSize {
  readonly w: number;
  readonly h: number;
}

export interface PdfPageBox {
  readonly index: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PdfLayout {
  readonly zoom: number;
  readonly pages: readonly PdfPageBox[];
  readonly totalHeight: number;
  readonly maxPageWidth: number;
  readonly columnWidth: number;
}

export interface PdfAnchor {
  readonly page: number;
  readonly rx: number;
  readonly ry: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/// Calcola la scala (px CSS per punto PDF) da `requested` e dalla modalità `fit` (`pdvZ`).
export function resolveZoom(
  sizes: readonly PdfPageSize[],
  requested: number,
  fit: PdfZoomFit,
  viewportW: number,
  viewportH: number,
  currentPage = 0,
): number {
  const room = Math.max(40, viewportW - 2 * PDV.SIDE);
  let maxW = 0;
  for (const s of sizes) {
    if (s.w > maxW) maxW = s.w;
  }
  const fitW = room / (maxW || 1);
  if (fit === "none") return clamp(requested, PDV.MIN, PDV.MAX);
  if (fit === "width") return clamp(fitW, PDV.MIN, PDV.MAX);
  if (fit === "page" && sizes.length > 0) {
    const i = clamp(Math.floor(currentPage), 0, sizes.length - 1);
    const s = sizes[i]!;
    const sw = s.w > 0 ? s.w : 1;
    const sh = s.h > 0 ? s.h : 1;
    return clamp(Math.min(room / sw, Math.max(40, viewportH - 2 * PDV.TOP) / sh), PDV.MIN, PDV.MAX);
  }
  return clamp(Math.min(fitW, 1.25 * PDF_PT), PDV.MIN, PDV.MAX);
}

/// Dispone tutte le pagine in colonna verticale (`pdvLay` + `pdvSized`).
export function layoutPages(
  sizes: readonly PdfPageSize[],
  zoom: number,
  viewportW: number,
): PdfLayout {
  const z = clamp(zoom, PDV.MIN, PDV.MAX);
  const pages: PdfPageBox[] = [];
  let y = PDV.TOP;
  let maxPageWidth = 0;

  for (let i = 0; i < sizes.length; i++) {
    const s = sizes[i]!;
    if (!(s.w > 0) || !(s.h > 0)) {
      pages.push({ index: i, top: y, width: 0, height: 0 });
      continue;
    }
    const width = Math.max(1, Math.round(s.w * z));
    const height = Math.max(1, Math.round((s.h * width) / s.w));
    pages.push({ index: i, top: y, width, height });
    y += height + PDV.GAP;
    if (width > maxPageWidth) maxPageWidth = width;
  }

  const totalHeight = pages.some((p) => p.height > 0)
    ? y - PDV.GAP + PDV.BOTTOM
    : PDV.TOP + PDV.BOTTOM;
  const columnWidth = Math.max(viewportW, maxPageWidth + 2 * PDV.SIDE);
  return { zoom: z, pages, totalHeight, maxPageWidth, columnWidth };
}

/// Coordinata X del bordo sinistro della pagina `pageIndex` nella colonna (`pdvX`).
export function pageX(layout: PdfLayout, pageIndex: number, viewportW: number): number {
  const box = layout.pages[pageIndex];
  const w = box ? box.width : 0;
  const col = Math.max(viewportW, layout.columnWidth);
  return Math.round((col - w) / 2);
}

/// Indice dell'ultima pagina che comincia sopra `y` (ricerca binaria, `pdvAt`).
export function pageAt(layout: PdfLayout, y: number): number {
  const n = layout.pages.length;
  if (n === 0) return 0;
  let a = 0;
  let b = n - 1;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (layout.pages[m]!.top <= y) a = m;
    else b = m - 1;
  }
  return a;
}

/// Punto d'ancora del documento sotto `(sx, sy)` nella finestra (`pdvAnchor`).
export function anchorAt(
  layout: PdfLayout,
  scrollLeft: number,
  scrollTop: number,
  sx: number,
  sy: number,
  viewportW: number,
): PdfAnchor {
  if (layout.pages.length === 0) return { page: 0, rx: 0, ry: 0 };
  const page = pageAt(layout, scrollTop + sy);
  const box = layout.pages[page]!;
  const rx = box.width > 0 ? (scrollLeft + sx - pageX(layout, page, viewportW)) / box.width : 0;
  const ry = box.height > 0 ? (scrollTop + sy - box.top) / box.height : 0;
  return { page, rx, ry };
}

/// Scorrimento che mantiene `anchor` sotto `(sx, sy)` dopo un cambio di zoom o larghezza.
export function layoutAround(
  next: PdfLayout,
  anchor: PdfAnchor,
  sx: number,
  sy: number,
  viewportW: number,
): { scrollLeft: number; scrollTop: number } {
  if (next.pages.length === 0) return { scrollLeft: 0, scrollTop: 0 };
  const page = clamp(anchor.page, 0, next.pages.length - 1);
  const box = next.pages[page]!;
  const scrollTop = box.top + anchor.ry * box.height - sy;
  const scrollLeft = pageX(next, page, viewportW) + anchor.rx * box.width - sx;
  return { scrollLeft, scrollTop };
}

/// Intervallo di pagine da tenere vive nel DOM con overscan (`over` di serie 0.6 × viewportH).
export function visibleRange(
  layout: PdfLayout,
  scrollTop: number,
  viewportH: number,
  over = 0.6,
): { first: number; last: number } {
  if (layout.pages.length === 0) return { first: 0, last: -1 };
  const margin = over * viewportH;
  const first = pageAt(layout, scrollTop - margin);
  const last = pageAt(layout, scrollTop + viewportH + margin);
  return { first, last };
}
