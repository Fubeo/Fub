import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { A4, A4_WIDE, A5, LONG_PDF_PAGES, longPdf, longPdfPageSize } from "./pdf-fixture";

describe("il PDF lungo del banco", () => {
  it("si costruisce in fretta e resta piccolo", () => {
    const start = performance.now();
    const bytes = longPdf();
    const took = performance.now() - start;
    expect(bytes.length).toBeLessThan(2 * 1024 * 1024);
    expect(took).toBeLessThan(200);
  });

  it("ha le misure del prototipo: A4, la larga ogni 30, la piccola ogni 47", () => {
    expect(longPdfPageSize(1)).toEqual(A4);
    expect(longPdfPageSize(30)).toEqual(A4_WIDE);
    expect(longPdfPageSize(47)).toEqual(A5);
    expect(longPdfPageSize(210)).toEqual(A4_WIDE);
  });

  it("pdf.js lo legge: 240 pagine, le tre misure, 20 capitoli, il testo della pagina 7", async () => {
    const loading = getDocument({ data: longPdf(), isEvalSupported: false, stopAtErrors: true });
    const pdf = await loading.promise;
    try {
      expect(pdf.numPages).toBe(LONG_PDF_PAGES);
      for (const [page, size] of [[1, A4], [30, A4_WIDE], [47, A5]] as const) {
        const view = (await pdf.getPage(page)).view;
        expect([view[2], view[3]]).toEqual([...size]);
      }
      const outline = await pdf.getOutline();
      expect(outline).toHaveLength(20);
      expect(outline[0]!.title).toBe("1. Lo scorrimento");
      expect(outline[19]!.title).toBe("20. La fine");
      const destination = outline[1]!.dest;
      expect(Array.isArray(destination)).toBe(true);
      expect(await pdf.getPageIndex((destination as unknown[])[0] as never)).toBe(12);
      const content = await (await pdf.getPage(7)).getTextContent();
      const text = content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
      expect(text).toContain("pagina");
      expect(text).toContain("Prova lunga · Lo scorrimento");
      expect(text).toContain("è");
    } finally {
      await loading.destroy();
    }
  });
});
