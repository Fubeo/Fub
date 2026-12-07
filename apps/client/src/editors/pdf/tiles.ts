// Calcolo puro delle tessere necessarie e del tetto di memoria del PDF (portato da `PLAN-ui/src/pdf-view.js`, T4).
// Nessuna dipendenza dal DOM.
import { pageX, PDV, visibleRange, type PdfLayout } from "./layout";

export interface TileKey {
  readonly page: number;
  readonly col: number;
  readonly row: number;
  readonly scaleKey: string;
  readonly toneKey: string;
}

export interface TilePlanItem {
  readonly key: TileKey;
  readonly priority: 0 | 1;
  readonly rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

export interface TilePlan {
  readonly needed: readonly TilePlanItem[];
  readonly keepKeys: ReadonlySet<string>;
  readonly evictKeys: readonly string[];
}

export interface CachedTileInfo {
  readonly pixels: number;
  readonly distance: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function tileKeyId(key: TileKey): string {
  return `${key.page}:${key.scaleKey}:${key.toneKey}|${key.col}|${key.row}`;
}

/// Vero se l'intera pagina sta entro `PDV.BASE` pixel fisici (una sola tessera).
export function isSingleTilePage(pageW: number, pageH: number, dpr: number): boolean {
  const q = dpr * (dpr < 1.5 ? PDV.OVER : 1);
  return Math.round(pageW * q) * Math.round(pageH * q) <= PDV.BASE;
}

/// Libera dalla cache prima le tessere più lontane (`distance` maggiore) fuori da `protectedKeys`,
/// finché il totale dei pixel resta `<= budget`.
export function trimBudget(
  cached: ReadonlyMap<string, CachedTileInfo>,
  protectedKeys: ReadonlySet<string>,
  budget: number = PDV.BUDGET,
): readonly string[] {
  let total = 0;
  for (const info of cached.values()) total += info.pixels;
  if (total <= budget) return [];

  const candidates: [string, CachedTileInfo][] = [];
  for (const [k, info] of cached) {
    if (!protectedKeys.has(k)) candidates.push([k, info]);
  }
  candidates.sort((a, b) => b[1].distance - a[1].distance || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const evict: string[] = [];
  for (const [k, info] of candidates) {
    if (total <= budget) break;
    evict.push(k);
    total -= info.pixels;
  }
  return evict;
}

/// Calcola le tessere necessarie per la vista corrente e quelle da scartare per restare nel budget.
export function planTiles(
  layout: PdfLayout,
  viewport: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
  dpr: number,
  toneKey: string,
  cached: ReadonlyMap<string, CachedTileInfo>,
): TilePlan {
  const q = dpr * (dpr < 1.5 ? PDV.OVER : 1);
  const { first, last } = visibleRange(layout, viewport.top, viewport.height);
  const needed: TilePlanItem[] = [];
  const keepKeys = new Set<string>();
  const T = PDV.TILE;

  for (let i = first; i <= last; i++) {
    const box = layout.pages[i];
    if (!box || box.width <= 0 || box.height <= 0) continue;
    const vis = box.top < viewport.top + viewport.height && box.top + box.height > viewport.top;
    const PW = Math.max(1, Math.round(box.width * q));
    const PH = Math.max(1, Math.round(box.height * q));
    const single = PW * PH <= PDV.BASE;
    const scaleKey = `${PW}x${PH}`;

    if (single || !vis) {
      // Base unica della pagina (intera se <= PDV.BASE, altrimenti scalata al tetto PDV.BASE).
      const bw = single ? PW : Math.max(1, Math.round(Math.sqrt((PDV.BASE * box.width) / box.height)));
      const bh = single ? PH : Math.max(1, Math.round((bw * box.height) / box.width));
      const key: TileKey = { page: i, col: 0, row: 0, scaleKey: `${bw}x${bh}`, toneKey };
      const id = tileKeyId(key);
      keepKeys.add(id);
      if (!cached.has(id)) {
        needed.push({ key, priority: vis ? 0 : 1, rect: { x: 0, y: 0, w: bw, h: bh } });
      }
      continue;
    }

    // Pagina visibile sopra `PDV.BASE`: tessere da `PDV.TILE` pixel fisici attorno al viewport.
    const k = PW / box.width;
    const px = pageX(layout, i, viewport.width);
    const x0 = clamp((viewport.left - px) * k - T / 2, 0, Math.max(0, PW - 1));
    const x1 = clamp((viewport.left + viewport.width - px) * k + T / 2, 1, PW);
    const y0 = clamp((viewport.top - box.top) * k - T / 2, 0, Math.max(0, PH - 1));
    const y1 = clamp((viewport.top + viewport.height - box.top) * k + T / 2, 1, PH);
    const c0 = Math.floor(x0 / T);
    const c1 = Math.floor((x1 - 1) / T);
    const r0 = Math.floor(y0 / T);
    const r1 = Math.floor((y1 - 1) / T);

    for (let rr = r0; rr <= r1; rr++) {
      for (let cc = c0; cc <= c1; cc++) {
        const tw = Math.min(T, PW - cc * T);
        const th = Math.min(T, PH - rr * T);
        const key: TileKey = { page: i, col: cc, row: rr, scaleKey, toneKey };
        const id = tileKeyId(key);
        keepKeys.add(id);
        if (!cached.has(id)) {
          needed.push({ key, priority: 0, rect: { x: cc * T, y: rr * T, w: tw, h: th } });
        }
      }
    }
  }

  const evictKeys = trimBudget(cached, keepKeys, PDV.BUDGET);
  return { needed, keepKeys, evictKeys };
}
