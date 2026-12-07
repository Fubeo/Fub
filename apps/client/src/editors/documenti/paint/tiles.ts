// Pianificazione e cache LRU dei tasselli Canvas2D delle pagine (Piano 7 T19).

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
