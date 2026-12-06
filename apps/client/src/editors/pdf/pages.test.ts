// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { PdfDoc, PdfTileHandle } from "./doc";
import { goToPage, layoutView, retonePages } from "./pages";
import { mountPdfView } from "./view";

function makeReadyDoc(pageCount: number): PdfDoc {
  const pages: [number, number][] = Array.from({ length: pageCount }, (_, i) =>
    i % 30 === 0 ? [842, 595] : [595, 842],
  );
  return {
    key: "lungo.pdf",
    state: "ready",
    error: "",
    pageCount,
    pages,
    maxW: 842,
    outline: async () => [],
    text: async () => [],
    tile(): PdfTileHandle {
      return { promise: Promise.resolve(null), cancel: () => {} };
    },
    subscribe: () => () => {},
    release: () => {},
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("editors/pdf/pages", () => {
  it("posiziona 240 pagine di misure miste e salta all'ultima se il frammento supera il totale", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const handle = mountPdfView(host, {
      title: "lungo.pdf",
      documentId: "Libri/lungo.pdf",
      doc: makeReadyDoc(240),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });

    layoutView(handle.state);
    expect(handle.state.layout.pages).toHaveLength(240);
    expect(handle.state.pages.size).toBeGreaterThan(0);
    expect(handle.state.pages.size).toBeLessThan(20);

    goToPage(handle.state, 500);
    expect(handle.state.cur).toBe(239);
    expect(handle.state.pages.has(239)).toBe(true);

    retonePages(handle.state);
    expect(handle.state.parked.size).toBe(0);

    handle.destroy();
    expect(handle.state.pages.size).toBe(0);
  });
});
