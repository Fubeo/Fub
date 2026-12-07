// Prove pure in Node per `editors/pdf/layout.ts` (T4).
import { describe, expect, it } from "vitest";
import { PDF_PT } from "./doc";
import {
  anchorAt,
  layoutAround,
  layoutPages,
  pageAt,
  pageX,
  PDV,
  resolveZoom,
  visibleRange,
  type PdfPageSize,
} from "./layout";

/// 240 pagine con misure miste (A4 verticale, A4 orizzontale, A5), come il PDF lungo di prova.
function longPdfSizes(): PdfPageSize[] {
  return Array.from({ length: 240 }, (_, i) => {
    if (i % 10 === 4) return { w: 841.89, h: 595.28 }; // A4 orizzontale
    if (i % 10 === 9) return { w: 419.53, h: 595.28 }; // A5
    return { w: 595.28, h: 841.89 }; // A4
  });
}

describe("editors/pdf/layout", () => {
  it("240 pagine miste producono cime strettamente crescenti con GAP esatto come il prototipo", () => {
    const sizes = longPdfSizes();
    const z = resolveZoom(sizes, PDF_PT, "auto", 900, 700);
    const lay = layoutPages(sizes, z, 900);
    expect(lay.pages.length).toBe(240);
    expect(lay.pages[0]!.top).toBe(PDV.TOP);
    for (let i = 1; i < lay.pages.length; i++) {
      const prev = lay.pages[i - 1]!;
      const cur = lay.pages[i]!;
      expect(cur.top).toBe(prev.top + prev.height + PDV.GAP);
    }
    const last = lay.pages[239]!;
    expect(lay.totalHeight).toBe(last.top + last.height + PDV.BOTTOM);
    expect(pageAt(lay, last.top + 10)).toBe(239);
  });

  it("salta pagine 0x0 senza NaN e clampa lo zoom tra PDV.MIN e PDV.MAX", () => {
    const sizes: PdfPageSize[] = [
      { w: 595, h: 842 },
      { w: 0, h: 0 },
      { w: 595, h: 842 },
    ];
    expect(resolveZoom(sizes, 0.01, "none", 800, 600)).toBe(PDV.MIN);
    expect(resolveZoom(sizes, 999, "none", 800, 600)).toBe(PDV.MAX);

    const lay = layoutPages(sizes, PDF_PT, 800);
    expect(Number.isNaN(lay.totalHeight)).toBe(false);
    expect(lay.pages[1]!.width).toBe(0);
    expect(lay.pages[2]!.top).toBe(lay.pages[0]!.top + lay.pages[0]!.height + PDV.GAP);
  });

  it("anchorAt -> layoutAround mantiene fermo il punto sotto il cursore allo zoom", () => {
    const sizes = longPdfSizes();
    const lay1 = layoutPages(sizes, 1 * PDF_PT, 900);
    const scrollTop1 = lay1.pages[40]!.top + 120;
    const scrollLeft1 = 0;
    const sx = 350;
    const sy = 260;

    const anc = anchorAt(lay1, scrollLeft1, scrollTop1, sx, sy, 900);
    const lay2 = layoutPages(sizes, 2.5 * PDF_PT, 900);
    const nextScroll = layoutAround(lay2, anc, sx, sy, 900);
    const anc2 = anchorAt(lay2, nextScroll.scrollLeft, nextScroll.scrollTop, sx, sy, 900);

    expect(anc2.page).toBe(anc.page);
    expect(anc2.rx).toBeCloseTo(anc.rx, 4);
    expect(anc2.ry).toBeCloseTo(anc.ry, 4);
    // Pagina larghissima abilita lo scorrimento orizzontale
    expect(lay2.columnWidth).toBeGreaterThan(900);
    expect(pageX(lay2, 0, 900)).toBeGreaterThanOrEqual(PDV.SIDE);
  });

  it("visibleRange applica l'overscan e trova le pagine attorno al viewport", () => {
    const sizes = longPdfSizes();
    const lay = layoutPages(sizes, 1 * PDF_PT, 900);
    const r = visibleRange(lay, lay.pages[50]!.top, 800, 0.6);
    expect(r.first).toBeLessThanOrEqual(50);
    expect(r.last).toBeGreaterThanOrEqual(50);
  });
});
