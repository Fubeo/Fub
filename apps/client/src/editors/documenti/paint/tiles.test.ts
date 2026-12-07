import { describe, expect, it, vi } from "vitest";
import { createTileCache, planVisibleTiles, tileKey } from "./tiles";

describe("editors/documenti/paint/tiles (Piano 7 T19)", () => {
  it("pianifica solo i tasselli visibili con overscan e rispetta budget LRU e invalidazione per pagina", () => {
    const tiles = planVisibleTiles({
      page: 0,
      pageWidth: 1000,
      pageHeight: 1400,
      view: { left: 0, top: 0, right: 400, bottom: 400 },
      tileSize: 512,
      overscanPx: 50,
      scaleKey: "1.00",
    });
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({ col: 0, row: 0, width: 512, height: 512 });

    const evicted: string[] = [];
    const onEvict = vi.fn((v: string) => evicted.push(v));
    const cache = createTileCache<string>({ maxBytes: 100, onEvict });

    cache.set(tileKey(0, 0, 0, "1"), 0, "t0", 60);
    cache.set(tileKey(0, 1, 0, "1"), 0, "t1", 40);
    // Tocca t0 così t1 diventa il più vecchio
    expect(cache.get(tileKey(0, 0, 0, "1"))).toBe("t0");
    // Aggiunge pagina 1 (40 byte) -> totale 140 > 100 -> sgombera solo t1 (restano t0 60 + t2 40 = 100)
    cache.set(tileKey(1, 0, 0, "1"), 1, "t2", 40);
    expect(evicted).toEqual(["t1"]);
    expect(cache.count()).toBe(2);

    // Invalidazione pagina 0 toglie solo t0
    cache.invalidatePage(0);
    expect(cache.count()).toBe(1);
    expect(cache.get(tileKey(1, 0, 0, "1"))).toBe("t2");

    cache.clear();
    expect(cache.totalBytes()).toBe(0);
  });
});
