import { describe, expect, it, vi } from "vitest";
import type { SurfaceMenuItem } from "../core/editor-menu";
import type { MediaSurfaceDeps } from "../media/media-surface";
import { pdfMenu, type PdfMenuSource } from "./menu";

function fakeDeps(overrides: Partial<MediaSurfaceDeps> = {}): MediaSurfaceDeps {
  return {
    transport: {
      open: () => new Promise(() => {}),
      read_chunk: () => new Promise(() => {}),
      close: async () => {},
    },
    assetUrl: (h) => h,
    copyText: vi.fn(async () => {}),
    ...overrides,
  };
}

function idsOf(items: readonly (SurfaceMenuItem | string)[] | undefined): string[] {
  return (items ?? []).map((i) => (typeof i === "string" ? i : i.id));
}

describe("editors/pdf/menu", () => {
  it("costruisce le voci nell'ordine esatto con selezione, sommario e Annota", () => {
    const copied: string[] = [];
    const toggleAnnotations = vi.fn();
    const goChapter = vi.fn();
    const source: PdfMenuSource = {
      pageAt: () => 7,
      selection: () => "Testo scelto",
      outline: () => [{ title: "Capitolo 1", page: 1, depth: 0, go: goChapter }],
      annotationsShown: () => true,
      toggleAnnotations,
    };

    const menu = pdfMenu(
      source,
      { x: 100, y: 120 },
      "Libri/manuale.pdf",
      fakeDeps({
        copyText: async (text) => {
          copied.push(text);
        },
        annotate: { available: () => true, run: vi.fn(async () => {}) },
      }),
    );

    expect(idsOf(menu.context)).toEqual([
      "media.pdf.copy",
      "media.pdf.quote",
      "media.pdf.copy_link",
      "media.pdf.outline",
      "pdf.menu.show_annotations",
      "media.pdf.annotate",
      "media.copy_embed",
    ]);

    const linkItem = (menu.context ?? []).find((i) => typeof i !== "string" && i.id === "media.pdf.copy_link") as SurfaceMenuItem;
    linkItem.run?.();
    expect(copied[0]).toBe("Libri/manuale.pdf#page=7");

    const showAnn = (menu.context ?? []).find((i) => typeof i !== "string" && i.id === "pdf.menu.show_annotations") as SurfaceMenuItem;
    expect(showAnn.checked).toBe(true);
    showAnn.run?.();
    expect(toggleAnnotations).toHaveBeenCalledTimes(1);
  });

  it("omette Copia/Cita, Sommario e Annota quando non applicabili", () => {
    const source: PdfMenuSource = {
      pageAt: () => 2,
      selection: () => null,
      outline: () => null,
      annotationsShown: () => false,
      toggleAnnotations: () => {},
    };
    const menu = pdfMenu(source, null, "Libri/manuale.pdf", fakeDeps());
    expect(idsOf(menu.context)).toEqual([
      "media.pdf.copy_link",
      "pdf.menu.show_annotations",
      "media.copy_embed",
    ]);
  });
});
