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

  it("la selezione prende le parole e le copia; la sentinella la segue, e a vista chiusa nessuno ascolta più", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, { title: "text.pdf", documentId: "Libri/text.pdf", doc: makeTextDoc(), annotations: null, openExternal: null, retry: () => {} });
    await new Promise((r) => setTimeout(r, 20));
    const layer = host.querySelector<HTMLElement>('.pdv-page[data-n="1"] .pdv-text')!;
    const [first, second] = layer.querySelectorAll("span");
    // Il banco dei test accoda `selectionchange`, come il browser.
    const changed = async (): Promise<void> => {
      document.dispatchEvent(new Event("selectionchange"));
      await new Promise((r) => setTimeout(r, 0));
    };
    const selection = document.getSelection()!;
    const range = document.createRange();
    range.setStart(first!.firstChild!, 0);
    range.setEnd(second!.firstChild!, 5);
    selection.removeAllRanges();
    selection.addRange(range);
    await changed();
    expect(selection.toString().replace(/\s+/g, "")).toBe("Ciaomondo");
    expect(layer.hasAttribute("data-sel")).toBe(true);
    // La sentinella sta subito dopo l'ultima parola presa: il vuoto sotto non allunga la selezione.
    expect(second!.nextElementSibling?.className).toBe("pdv-eoc");

    selection.removeAllRanges();
    await changed();
    expect(layer.hasAttribute("data-sel")).toBe(false);
    expect(layer.lastElementChild?.className).toBe("pdv-eoc");

    view.destroy();
    // Una selezione fatta dopo la chiusura non la guarda più nessuno.
    const stray = document.createElement("div");
    stray.className = "pdv-text";
    stray.textContent = "altrove";
    document.body.append(stray);
    range.selectNodeContents(stray);
    selection.addRange(range);
    await changed();
    expect(stray.hasAttribute("data-sel")).toBe(false);
    selection.removeAllRanges();
  });

  it("dopo uno zoom che porta in vista altre pagine il loro testo si posa senza scorrere", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, { title: "text.pdf", documentId: "Libri/text.pdf", doc: makeTextDoc(), annotations: null, openExternal: null, retry: () => {} });
    await new Promise((r) => setTimeout(r, 20));
    clearAllPages(view.state);
    view.state.els.root.dispatchEvent(new KeyboardEvent("keydown", { key: "-", ctrlKey: true, bubbles: true }));
    expect(host.querySelector(".pdv-text")).toBeNull();
    await new Promise((r) => setTimeout(r, 320));
    expect(host.querySelectorAll('.pdv-page[data-n="1"] .pdv-text span')).toHaveLength(2);
    view.destroy();
  });
});
