// @vitest-environment happy-dom
// I fogli dell'esportazione: dove stanno le note dei commenti nel margine,
// anche coi margini a specchio.

import { afterEach, describe, expect, it } from "vitest";
import { noteWidth } from "./content";
import { NOTE_OFFSET_MM } from "./content/comments";
import { ExportPages } from "./pages";
import type { PrintLayout, SlicedResult } from "./paginate/slices";
import { MM } from "./profile";

/// Il margine destro è quello largo, fatto per ospitare le note.
const LAYOUT: PrintLayout = {
  page: { width: 800, height: 1100, margin: { top: 60, right: 200, bottom: 60, left: 50 } },
  columns: 1,
  columnGap: 0,
} as unknown as PrintLayout;

function twoPages(scale: number): SlicedResult {
  const page = { placements: [], notes: [{ box: 0, id: "commento-1", y: 12, scale }] };
  return { pagination: { pages: [page, page], notes: "margine", firstPage: [] }, boxes: [], blocks: [], tops: [], ready: 2 } as unknown as SlicedResult;
}

function notesOnPages(mirror: boolean, scale = 1): { left: number; right: number; body: number }[] {
  const stage = document.createElement("div");
  document.body.append(stage);
  const source = document.createElement("div");
  const width = noteWidth(LAYOUT, "margine");
  source.innerHTML = `<div class="export-comments" style="width: ${width}px"><div data-export-note="commento-1">Vero?</div></div>`;
  const pages = new ExportPages({ stage, onVisible() {}, onPick() {} } as unknown as ConstructorParameters<typeof ExportPages>[0]);
  pages.setMarks({ mirror, watermark: "", range: "" });
  pages.show(twoPages(scale), source, LAYOUT);
  return pages.printable().map((page) => {
    const body = parseFloat(page.querySelector<HTMLElement>(".export-page-body")!.style.left);
    const left = body + parseFloat(page.querySelector<HTMLElement>(".export-comment-placed")!.style.left);
    return { left, right: left + width * scale, body };
  });
}

afterEach(() => document.body.replaceChildren());

describe("le note dei commenti nel margine", () => {
  const gap = NOTE_OFFSET_MM * MM;
  const { width, margin } = LAYOUT.page;

  it("stanno a destra del testo su ogni pagina", () => {
    for (const note of notesOnPages(false)) {
      expect(note.left).toBeCloseTo(width - margin.right + gap);
      expect(note.right).toBeLessThanOrEqual(width);
    }
  });

  it("a specchio, sulle pagine pari stanno a sinistra, nel margine largo, e non escono dal foglio", () => {
    const [odd, even] = notesOnPages(true);
    expect(odd!.left).toBeCloseTo(width - margin.right + gap);
    expect(even!.body).toBe(margin.right);
    expect(even!.right).toBeCloseTo(even!.body - gap);
    expect(even!.left).toBeGreaterThanOrEqual(0);
  });

  it("a specchio, una nota rimpicciolita resta accanto al testo", () => {
    const [, even] = notesOnPages(true, 0.5);
    expect(even!.right).toBeCloseTo(even!.body - gap);
  });
});
