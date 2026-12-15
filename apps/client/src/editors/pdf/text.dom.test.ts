// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { PdfDoc, PdfTextItem, PdfTileHandle } from "./doc";
import { clearAllPages, layoutView } from "./pages";
import { mountPdfView } from "./view";

function makeTextDoc(): PdfDoc {
  return {
    key: "text.pdf",
    state: "ready",
    error: "",
    pageCount: 2,
    pages: [[595, 842], [595, 842]],
    maxW: 595,
    outline: async () => [],
    async text(index: number): Promise<readonly PdfTextItem[]> {
      if (index !== 0) return [];
      return [
        { s: "Ciao", x: 30, y: 50, w: 40, h: 12, f: "r", eol: false, a: 0 },
        { s: "mondo", x: 75, y: 50, w: 50, h: 12, f: "r", eol: true, a: 0 },
      ];
    },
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

describe("editors/pdf/text", () => {
  it("popola gli span di testo e la sentinella .pdv-eoc sulla pagina visibile", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, {
      title: "text.pdf",
      documentId: "Libri/text.pdf",
      doc: makeTextDoc(),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });

    await new Promise((r) => setTimeout(r, 20));
    const page1 = host.querySelector('.pdv-page[data-n="1"]');
    const spans = page1?.querySelectorAll(".pdv-text span");
    expect(spans?.length).toBe(2);
    expect(spans?.[0]?.textContent).toBe("Ciao");
    expect(spans?.[1]?.textContent).toBe("mondo");
    expect(page1?.querySelector(".pdv-text .pdv-eoc")).not.toBeNull();
    expect(page1?.querySelectorAll(".pdv-text br").length).toBe(1);

    view.destroy();
  });

  it("una disposizione nuova che rifà le pagine ne ricostruisce il testo senza aspettare uno scorrimento", async () => {
    // La prima disposizione vera può arrivare dal ResizeObserver e non
    // dall'apertura del documento: le pagine nascono lì, e il testo deve
    // nascere con loro, non al primo scorrimento.
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, {
      title: "text.pdf",
      documentId: "Libri/text.pdf",
      doc: makeTextDoc(),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    await new Promise((r) => setTimeout(r, 20));

    clearAllPages(view.state);
    layoutView(view.state);
    await new Promise((r) => setTimeout(r, 20));

    const spans = host.querySelectorAll('.pdv-page[data-n="1"] .pdv-text span');
    expect(spans.length).toBe(2);
    expect(spans[0]?.textContent).toBe("Ciao");

    view.destroy();
  });
});
