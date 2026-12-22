// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createAnnotationSession } from "./annotation-session";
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

  it("Annulla e Ripeti si accendono già mentre il file delle annotazioni nasce", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    let fail!: () => void;
    const session = createAnnotationSession({
      pdfId: "Libri/a.pdf",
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
      createFile: () =>
        new Promise<void>((_resolve, reject) => {
          fail = () => reject(new Error("disco pieno"));
        }),
    });
    const view = mountPdfView(host, { title: "a.pdf", documentId: "Libri/a.pdf", doc: makeDoc(), annotations: session, openExternal: null, retry: () => {} });
    view.setMode("edit");
    const off = (key: string): boolean => host.querySelector<HTMLButtonElement>(`[data-pdk="${key}"]`)!.disabled;
    expect([off("undo"), off("redo")]).toEqual([true, true]);
    const made = session.add(1, { k: "rect", c: "#111111", s: 2, x: 10, y: 10, w: 40, h: 30 });
    expect([off("undo"), off("redo")]).toEqual([false, true]);
    host.querySelector<HTMLButtonElement>('[data-pdk="undo"]')!.click();
    expect([off("undo"), off("redo")]).toEqual([true, false]);
    fail();
    await made;
    await Promise.resolve();
    expect([off("undo"), off("redo")]).toEqual([true, true]);
    view.destroy();
    session.dispose();
  });
});
