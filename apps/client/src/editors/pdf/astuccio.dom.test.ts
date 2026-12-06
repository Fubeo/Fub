// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { PdfDoc, PdfTileHandle } from "./doc";
import { PDF_HAND, setHandTool } from "./hand";
import { mountPdfView } from "./view";

function makeDoc(): PdfDoc {
  return {
    key: "astuccio.pdf",
    state: "ready",
    error: "",
    pageCount: 2,
    pages: [[595, 842], [595, 842]],
    maxW: 595,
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
  setHandTool("hi");
  document.body.replaceChildren();
});

describe("editors/pdf/astuccio", () => {
  it("mostra l'astuccio in modalità edit, risponde alle scorciatoie e sincronizza due viste sulla stessa mano", () => {
    const h1 = document.createElement("div");
    const h2 = document.createElement("div");
    document.body.append(h1, h2);

    const v1 = mountPdfView(h1, {
      title: "a.pdf",
      documentId: "Libri/a.pdf",
      doc: makeDoc(),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    const v2 = mountPdfView(h2, {
      title: "a.pdf",
      documentId: "Libri/a.pdf",
      doc: makeDoc(),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });

    // In lettura l'astuccio è nascosto
    expect(h1.querySelector<HTMLElement>(".pdk")?.hidden).toBe(true);

    // In Modifica compare
    v1.setMode("edit");
    v2.setMode("edit");
    expect(h1.querySelector<HTMLElement>(".pdk")?.hidden).toBe(false);

    // Tasto 'r' sceglie Rettangolo e aggiorna entrambe le viste
    v1.state.els.root.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    expect(PDF_HAND.tool).toBe("rect");
    expect(v2.state.els.root.dataset.tool).toBe("rect");

    // I tasti con il fuoco nel campo ricerca non cambiano lo strumento
    v1.state.els.findIn.focus();
    v1.state.els.findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "e", bubbles: true }));
    expect(PDF_HAND.tool).toBe("rect");

    // Ritorno in lettura nasconde l'astuccio
    v1.setMode("view");
    expect(h1.querySelector<HTMLElement>(".pdk")?.hidden).toBe(true);

    v1.destroy();
    v2.destroy();
  });
});
