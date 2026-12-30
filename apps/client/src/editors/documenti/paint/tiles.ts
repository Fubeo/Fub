// Pianificazione e cache LRU dei tasselli Canvas2D delle pagine (Piano 7 T19).

import type { DisplayInk, PageDisplay } from "../engine/display";
import { covers, type Band } from "./bands";
import { paintPage, type DxStory, type PaintEnv } from "./paint";
import type { Adapter } from "../../../theme/adapt";

export interface TileCoord {
  readonly page: number;
  readonly col: number;
  readonly row: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly scaleKey: string;
}

export interface ViewportRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export function tileKey(page: number, col: number, row: number, scaleKey: string): string {
  return `${page}:${scaleKey}:${col}:${row}`;
}

/// Restituisce tutti i tasselli visibili di una pagina per il rettangolo `view` (in pixel della pagina).
export function planVisibleTiles(params: {
  readonly page: number;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly view: ViewportRect;
  readonly tileSize?: number;
  readonly overscanPx?: number;
  readonly scaleKey: string;
}): TileCoord[] {
  const tileSize = Math.max(64, params.tileSize ?? 512);
  const overscan = Math.max(0, params.overscanPx ?? 128);
  const x0 = Math.max(0, Math.floor((params.view.left - overscan) / tileSize));
  const y0 = Math.max(0, Math.floor((params.view.top - overscan) / tileSize));
  const maxCol = Math.max(0, Math.ceil(params.pageWidth / tileSize) - 1);
  const maxRow = Math.max(0, Math.ceil(params.pageHeight / tileSize) - 1);
  const x1 = Math.min(maxCol, Math.floor((params.view.right + overscan) / tileSize));
  const y1 = Math.min(maxRow, Math.floor((params.view.bottom + overscan) / tileSize));

  if (x1 < x0 || y1 < y0 || params.pageWidth <= 0 || params.pageHeight <= 0) return [];

  const out: TileCoord[] = [];
  for (let row = y0; row <= y1; row++) {
    const y = row * tileSize;
    const height = Math.min(tileSize, params.pageHeight - y);
    if (height <= 0) continue;
    for (let col = x0; col <= x1; col++) {
      const x = col * tileSize;
      const width = Math.min(tileSize, params.pageWidth - x);
      if (width <= 0) continue;
      out.push({ page: params.page, col, row, x, y, width, height, scaleKey: params.scaleKey });
    }
  }
  return out;
}

export interface TileCache<T> {
  get(key: string): T | undefined;
  set(key: string, page: number, value: T, bytes: number): void;
  delete(key: string): void;
  invalidatePage(page: number): void;
  clear(): void;
  readonly totalBytes: () => number;
  readonly count: () => number;
}

export function createTileCache<T>(opts: {
  readonly maxBytes?: number;
  readonly onEvict?: (value: T) => void;
} = {}): TileCache<T> {
  const maxBytes = Math.max(1, opts.maxBytes ?? 64 * 1024 * 1024);
  const map = new Map<string, { readonly page: number; readonly value: T; readonly bytes: number }>();
  let usedBytes = 0;

  const evictOne = (key: string) => {
    const entry = map.get(key);
    if (!entry) return;
    map.delete(key);
    usedBytes = Math.max(0, usedBytes - entry.bytes);
    opts.onEvict?.(entry.value);
  };

  return {
    get(key) {
      const hit = map.get(key);
      if (!hit) return undefined;
      map.delete(key);
      map.set(key, hit);
      return hit.value;
    },
    set(key, page, value, bytes) {
      if (map.has(key)) evictOne(key);
      const size = Math.max(0, bytes);
      map.set(key, { page, value, bytes: size });
      usedBytes += size;
      while (usedBytes > maxBytes && map.size > 1) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        evictOne(oldest);
      }
    },
    delete: evictOne,
    invalidatePage(page) {
      for (const [k, entry] of [...map.entries()]) {
        if (entry.page === page) evictOne(k);
      }
    },
    clear() {
      for (const k of [...map.keys()]) evictOne(k);
    },
    totalBytes: () => usedBytes,
    count: () => map.size,
  };
}

// ——— I tasselli di una pagina sullo schermo ———

/**
 * I pixel di una pagina oltre cui la tela non si fa più fitta (il tetto
 * `DX_MAXPX` del prototipo): a uno zoom altissimo la pagina resta un poco più
 * morbida invece di pesare troppo.
 */
export const DX_MAXPX = 16e6;

/** La densità più alta che si dipinge, come nel prototipo. */
export const MAX_DPR = 2;

/**
 * L'altezza di una pagina che conta per il tetto, in larghezze: quella di un
 * A4. La pagina sola di Scrittura è alta quanto il documento, ma se ne dipinge
 * ciò che si vede: contarla intera sfocherebbe le lettere dei documenti lunghi.
 */
const CAPPED_ASPECT = Math.SQRT2;

/** Il lato di un tassello, in pixel del dispositivo. */
export const TILE_SIZE = 512;

/** I pixel del dispositivo per punto della pagina: lo zoom, la densità e il tetto. */
export function deviceScale(pageWidthPt: number, pageHeightPt: number, pxPerPt: number, dpr: number): number {
  const density = Math.min(MAX_DPR, dpr > 0 && Number.isFinite(dpr) ? dpr : 1);
  const height = Math.min(pageHeightPt, pageWidthPt * CAPPED_ASPECT);
  const area = Math.max(1, pageWidthPt * pxPerPt * height * pxPerPt);
  return pxPerPt * Math.min(density, Math.sqrt(DX_MAXPX / area));
}

/**
 * La memoria delle tele di serie: 64 MiB, o due schermi pieni se lo schermo
 * è più grande. I tasselli visibili devono starci tutti, o la cache lascerebbe
 * tasselli appena dipinti.
 */
export function defaultTileBytes(): number {
  const floor = 64 * 1024 * 1024;
  if (typeof screen === "undefined") return floor;
  const density = Math.min(MAX_DPR, typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1);
  return Math.max(floor, Math.ceil(screen.width * screen.height * density * density * 4 * 2));
}

/** Come si vede una pagina: lo zoom, la densità e la parte nello schermo. */
export interface PageView {
  /** Pixel CSS per punto. */
  readonly pxPerPt: number;
  readonly dpr: number;
  /** La parte visibile, in pixel CSS dall'angolo della carta. */
  readonly visible: ViewportRect;
}

export interface Painter {
  /**
   * Dipinge dentro `paper` i tasselli visibili e sporchi della lista `page`;
   * dà quanti ne ha dipinti. Le tele stanno in `paper` in posizione assoluta:
   * la carta dev'essere posizionata, e il suo sfondo è la carta (la tela è
   * trasparente dove la pagina non dipinge niente). Di una fascia dipinge i
   * tasselli che ci stanno interi. `stamp` è la versione della pagina: due
   * fasce con la stessa non fanno ridipingere i tasselli già fatti; di serie
   * ogni lista è una versione.
   */
  paint(paper: HTMLElement, page: PageDisplay, view: PageView, stamp?: object): number;
  /** Da dove a dove `paint` dipinge una pagina di queste misure, in punti. */
  span(widthPt: number, heightPt: number, view: PageView): Band;
  /** La pagina può essere cambiata fuori da `band`: i tasselli che ne escono sono sporchi. */
  stale(paper: HTMLElement, band: Band): void;
  /** Tutti i tasselli sono sporchi: è arrivato un carattere o un'immagine. */
  invalidate(): void;
  /**
   * La carta scura della notte (`null`: i colori del file). Cambiarla sporca
   * tutti i tasselli e chiama `onStale`, che ridipinge.
   */
  setTone(tone: Adapter | null): void;
  /** Dove si scrive: l'altro strato si sbiadisce. Se cambia, sporca tutti i tasselli e chiama `onStale`. */
  setWriting(writing: DxStory): void;
  /** Attenua i tratti a mano che `faded` riconosce (`null`: nessuno). Sporca tutti i tasselli e chiama `onStale`. */
  fadeInk(faded: ((item: DisplayInk) => boolean) | null): void;
  /** Toglie le tele di una pagina, lontana o smontata. */
  release(paper: HTMLElement): void;
  /** Quanti tasselli ha, in tutto. */
  tiles(): number;
  dispose(): void;
}

export interface PainterOptions {
  readonly env: PaintEnv;
  /** Una tela ha ritrovato il suo contesto dopo averlo perso: si ridipinge. */
  readonly onRestored?: () => void;
  /** I tasselli sono sporchi senza che la lista sia cambiata (`setTone`): si ridipinge. */
  readonly onStale?: () => void;
  /** Il contesto di una tela; le prove ne danno uno finto. */
  readonly context?: (canvas: HTMLCanvasElement) => CanvasRenderingContext2D | null;
  readonly tileSize?: number;
  /** La memoria delle tele tenute, visibili o no. */
  readonly maxBytes?: number;
}

interface Tile {
  readonly key: string;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D | null;
  /** Da dove a dove sta sulla pagina, in punti. */
  span: Band;
  /** La versione della pagina e la generazione dipinte; `null` se va ridipinta. */
  stamp: object | null;
  gen: number;
  readonly stop: AbortController;
}

interface PageTiles {
  readonly id: number;
  readonly keys: Set<string>;
  scaleKey: string;
  /** La densità esatta e lo zoom con cui stanno al loro posto tutti i tasselli della pagina. */
  scale: number;
  pxPerPt: number;
}

/** Il pittore a tasselli: un `Painter` per tutte le pagine di un riquadro. */
export function createPainter(options: PainterOptions): Painter {
  const tileSize = Math.max(64, options.tileSize ?? TILE_SIZE);
  const context = options.context ?? ((canvas: HTMLCanvasElement) => canvas.getContext("2d"));
  const pages = new Map<HTMLElement, PageTiles>();
  let nextId = 1;
  let gen = 0;
  let disposed = false;
  let env: PaintEnv = options.env;

  const drop = (tile: Tile): void => {
    tile.stop.abort();
    tile.canvas.remove();
    // Una tela a zero libera subito la sua memoria, anche se qualcuno la tiene.
    tile.canvas.width = 0;
    tile.canvas.height = 0;
    for (const page of pages.values()) page.keys.delete(tile.key);
  };
  const cache = createTileCache<Tile>({ maxBytes: options.maxBytes ?? defaultTileBytes(), onEvict: drop });

  /** Mette un tassello al suo posto, per la densità con cui si dipinge. */
  const lay = (canvas: HTMLCanvasElement, coord: TileCoord, ratio: number): void => {
    const style = canvas.style;
    style.left = `${coord.x / ratio}px`;
    style.top = `${coord.y / ratio}px`;
    style.width = `${coord.width / ratio}px`;
    style.height = `${coord.height / ratio}px`;
  };

  const place = (paper: HTMLElement, coord: TileCoord, ratio: number, key: string, span: Band): Tile => {
    const canvas = paper.ownerDocument.createElement("canvas");
    canvas.className = "dx-tile";
    canvas.width = coord.width;
    canvas.height = coord.height;
    canvas.style.position = "absolute";
    canvas.style.pointerEvents = "none";
    lay(canvas, coord, ratio);
    const stop = new AbortController();
    const tile: Tile = { key, canvas, ctx: context(canvas), span, stamp: null, gen: -1, stop };
    // La memoria della scheda grafica finita: la tela si svuota, e quando
    // torna si ridipinge.
    canvas.addEventListener("contextrestored", () => {
      tile.stamp = null;
      options.onRestored?.();
    }, { signal: stop.signal });
    paper.append(canvas);
    return tile;
  };

  const paintTile = (tile: Tile, coord: TileCoord, page: PageDisplay, stamp: object, scale: number): void => {
    const ctx = tile.ctx;
    tile.stamp = stamp;
    tile.gen = gen;
    if (ctx === null || ctx.isContextLost?.() === true) {
      tile.stamp = null;
      return;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, coord.width, coord.height);
    ctx.setTransform(scale, 0, 0, scale, -coord.x, -coord.y);
    const cull = [coord.x / scale, coord.y / scale, (coord.x + coord.width) / scale, (coord.y + coord.height) / scale] as const;
    paintPage(ctx, page, env, cull);
  };

  /** I tasselli da dipingere di una pagina di queste misure, e i pixel del dispositivo per punto. */
  const plan = (widthPt: number, heightPt: number, view: PageView, page: number): { readonly scale: number; readonly scaleKey: string; readonly coords: readonly TileCoord[] } => {
    const scale = deviceScale(widthPt, heightPt, view.pxPerPt, view.dpr);
    const scaleKey = scale.toFixed(4);
    const ratio = scale / view.pxPerPt;
    const coords = planVisibleTiles({
      page,
      pageWidth: Math.ceil(widthPt * scale),
      pageHeight: Math.ceil(heightPt * scale),
      view: {
        left: view.visible.left * ratio,
        top: view.visible.top * ratio,
        right: view.visible.right * ratio,
        bottom: view.visible.bottom * ratio,
      },
      tileSize,
      overscanPx: tileSize / 4,
      scaleKey,
    });
    return { scale, scaleKey, coords };
  };
  const spanOf = (coord: TileCoord, scale: number): Band => [coord.y / scale, (coord.y + coord.height) / scale];

  const forget = (paper: HTMLElement, state: PageTiles): void => {
    cache.invalidatePage(state.id);
    state.keys.clear();
    pages.delete(paper);
  };

  return {
    paint(paper, page, view, stamp = page) {
      if (disposed || !(view.pxPerPt > 0)) return 0;
      let state = pages.get(paper);
      if (state === undefined) {
        state = { id: nextId++, keys: new Set(), scaleKey: "", scale: 0, pxPerPt: 0 };
        pages.set(paper, state);
      }
      const { scale, scaleKey, coords } = plan(page.w, page.h, view, state.id);
      // Oltre `DX_MAXPX` la densità segue l'altezza di una pagina bassa: un Invio la cambia di
      // pochissimo, spesso meno di quanto dica la chiave. Le tele si tengono, ma ogni
      // tassello si ridipinge e si rimette al posto che ha con la densità nuova.
      const moved = state.scale !== scale;
      if (state.scaleKey !== scaleKey || state.pxPerPt !== view.pxPerPt) {
        // Un altro zoom: le tele vecchie hanno un'altra misura, anche quando il tetto
        // lascia la densità com'era.
        cache.invalidatePage(state.id);
        state.keys.clear();
      } else if (moved) {
        // Quelli che ora non si dipingono resterebbero al posto di prima.
        const planned = new Set(coords.map((coord) => tileKey(coord.page, coord.col, coord.row, scaleKey)));
        for (const key of [...state.keys]) if (!planned.has(key)) cache.delete(key);
      }
      state.scaleKey = scaleKey;
      state.scale = scale;
      state.pxPerPt = view.pxPerPt;
      const ratio = scale / view.pxPerPt;
      let painted = 0;
      for (const coord of coords) {
        const key = tileKey(state.id, coord.col, coord.row, scaleKey);
        let tile = cache.get(key);
        const span = spanOf(coord, scale);
        // L'ultima riga di tasselli cresce con la pagina: la tela di prima è troppo corta.
        const resized = tile !== undefined && (tile.canvas.width !== coord.width || tile.canvas.height !== coord.height);
        const fresh = tile !== undefined && !resized && !moved && tile.stamp === stamp && tile.gen === gen && tile.ctx?.isContextLost?.() !== true;
        if (fresh) continue;
        if (!covers(page, span)) {
          // La sua fascia arriva: intanto meglio la carta che una pagina di prima.
          if (tile !== undefined) cache.delete(key);
          continue;
        }
        if (resized) {
          cache.delete(key);
          tile = undefined;
        }
        if (tile === undefined) {
          tile = place(paper, coord, ratio, key, span);
          cache.set(key, state.id, tile, coord.width * coord.height * 4);
          state.keys.add(key);
        } else if (moved) {
          lay(tile.canvas, coord, ratio);
          tile.span = span;
        }
        paintTile(tile, coord, page, stamp, scale);
        painted++;
      }
      return painted;
    },
    span(widthPt, heightPt, view) {
      const { scale, coords } = plan(widthPt, heightPt, view, 0);
      const spans = coords.map((coord) => spanOf(coord, scale));
      return spans.length === 0 ? [0, 0] : [spans[0]![0], spans[spans.length - 1]![1]];
    },
    stale(paper, band) {
      for (const key of pages.get(paper)?.keys ?? []) {
        const tile = cache.get(key);
        if (tile !== undefined && (tile.span[0] < band[0] || tile.span[1] > band[1])) tile.stamp = null;
      }
    },
    invalidate() {
      gen++;
    },
    setTone(tone) {
      if (disposed || (env.tone ?? null) === tone) return;
      env = { ...env, tone };
      gen++;
      options.onStale?.();
    },
    setWriting(writing) {
      if (disposed || (env.writing ?? "body") === writing) return;
      env = { ...env, writing };
      gen++;
      options.onStale?.();
    },
    fadeInk(faded) {
      if (disposed || (env.faded ?? null) === faded) return;
      env = { ...env, faded };
      gen++;
      options.onStale?.();
    },
    release(paper) {
      const state = pages.get(paper);
      if (state !== undefined) forget(paper, state);
    },
    tiles: () => cache.count(),
    dispose() {
      if (disposed) return;
      disposed = true;
      cache.clear();
      pages.clear();
    },
  };
}
