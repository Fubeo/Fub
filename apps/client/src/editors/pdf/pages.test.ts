// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createAnnotationSession } from "./annotation-session";
import { PDF_TILE_MAX_PX, type PdfDoc, type PdfTileHandle } from "./doc";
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

  it("una pagina messa da parte che torna mostra i segni di adesso", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const session = createAnnotationSession({
      pdfId: "Libri/lungo.pdf",
      host: {
        retain: () => () => {},
        readForSurface: async () => {
          throw new Error("not found");
        },
        attachSurface: () => () => {},
        acceptSurfaceChange: () => ({ kind: "accepted" }),
        flush: async () => true,
        text: () => undefined,
        vaultFor: () => undefined,
      },
      initialSource:
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="lungo.pdf"></svg>',
      pageSize: () => [842, 595],
    });
    const view = mountPdfView(host, { title: "lungo.pdf", documentId: "Libri/lungo.pdf", doc: makeReadyDoc(30), annotations: session, openExternal: null, retry: () => {} });
    layoutView(view.state);
    const mark = (await session.add(1, { k: "rect", c: "#111111", s: 2, x: 10, y: 10, w: 40, h: 30 }))!;
    const first = view.state.pages.get(0)!;
    expect(first.el.querySelector(`[data-id="${mark.id}"]`)).not.toBeNull();
    first.bkey = "disegnata"; // Senza un'immagine la pagina non si mette da parte.

    goToPage(view.state, 20);
    expect(view.state.parked.get(0)).toBe(first);
    await session.undo();
    goToPage(view.state, 1);
    expect(view.state.pages.get(0)).toBe(first);
    expect(first.el.querySelector(`[data-id="${mark.id}"]`)).toBeNull();
    view.destroy();
    session.dispose();
  });

  it("una pagina lunghissima chiede un'immagine che il lettore accetta, coi riquadri nitidi sopra", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const asked: { w: number; h: number; x: number; y: number }[] = [];
    const doc: PdfDoc = {
      ...makeReadyDoc(1),
      pages: [[300, 6000]],
      maxW: 300,
      tile(req): PdfTileHandle {
        asked.push(req);
        return { promise: Promise.resolve(null), cancel: () => {} };
      },
    };
    const view = mountPdfView(host, { title: "scontrino.pdf", documentId: "scontrino.pdf", doc, annotations: null, openExternal: null, retry: () => {} });
    layoutView(view.state);
    expect(asked.length).toBeGreaterThan(1);
    for (const { w, h } of asked) expect(Math.max(w, h)).toBeLessThanOrEqual(PDF_TILE_MAX_PX);
    const base = asked[0]!;
    expect(base.h / base.w).toBeCloseTo(20, 0);
    view.destroy();
  });
});
