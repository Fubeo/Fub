// Prove pure in Node per `editors/pdf/tiles.ts` (T4).
import { describe, expect, it } from "vitest";
import { PDF_PT } from "./doc";
import { layoutPages, PDV } from "./layout";
import { isSingleTilePage, planTiles, tileKeyId, trimBudget, type CachedTileInfo } from "./tiles";

describe("editors/pdf/tiles", () => {
  it("sotto PDV.BASE usa una sola tessera; a zoom 4 su A4 con dpr 2 divide in tessere da 1024 px", () => {
    const a4 = [{ w: 595.28, h: 841.89 }];
    const laySmall = layoutPages(a4, 1 * PDF_PT, 900);
    expect(isSingleTilePage(laySmall.pages[0]!.width, laySmall.pages[0]!.height, 1)).toBe(true);

    const layBig = layoutPages(a4, 4 * PDF_PT, 900);
    expect(isSingleTilePage(layBig.pages[0]!.width, layBig.pages[0]!.height, 2)).toBe(false);

    const plan = planTiles(
      layBig,
      { left: 0, top: PDV.TOP, width: 900, height: 700 },
      2,
      "light",
      new Map(),
    );
    expect(plan.needed.length).toBeGreaterThan(1);
    for (const item of plan.needed) {
      expect(item.rect.w).toBeLessThanOrEqual(PDV.TILE);
      expect(item.rect.h).toBeLessThanOrEqual(PDV.TILE);
      expect(item.priority).toBe(0);
    }
  });

  it("trimBudget libera prima le tessere più lontane senza toccare quelle protette", () => {
    const cached = new Map<string, CachedTileInfo>([
      ["vis-0", { pixels: 15e6, distance: 0 }],
      ["near-1", { pixels: 15e6, distance: 1 }],
      ["mid-5", { pixels: 15e6, distance: 5 }],
      ["far-20", { pixels: 15e6, distance: 20 }],
    ]);
    const protectedKeys = new Set(["vis-0"]);
    // Totale = 60e6 > 40e6: deve liberare far-20 e mid-5 (rimangono 30e6 <= 40e6).
    const evicted = trimBudget(cached, protectedKeys, PDV.BUDGET);
    expect(evicted).toEqual(["far-20", "mid-5"]);
    expect(evicted).not.toContain("vis-0");

    // Verifica tileKeyId stabile
    expect(tileKeyId({ page: 0, col: 1, row: 2, scaleKey: "100x200", toneKey: "light" })).toBe(
      "0:100x200:light|1|2",
    );
  });
});
