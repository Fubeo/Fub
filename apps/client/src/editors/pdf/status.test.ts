// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import type { PdfDoc, PdfTileHandle } from "./doc";
import { createPdfStatus, formatPdfStatusText } from "./status";
import { mountPdfView } from "./view";

function makeDoc(pageCount = 240): PdfDoc {
  return {
    key: "status.pdf",
    state: "ready",
    error: "",
    pageCount,
    pages: Array.from({ length: pageCount }, () => [595, 842] as [number, number]),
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
  document.body.replaceChildren();
});

describe("editors/pdf/status", () => {
  it("formatta 0, 1 e 12 annotazioni secondo il catalogo", () => {
    expect(formatPdfStatusText(3, 240, 0)).toBe("pagina 3 di 240");
    expect(formatPdfStatusText(3, 240, 1)).toBe("pagina 3 di 240 · 1 annotazione");
    expect(formatPdfStatusText(3, 240, 12)).toBe("pagina 3 di 240 · 12 annotazioni");
  });

  it("deduplica le notifiche, si aggiorna su page e ann e si pulisce a life.close()", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, {
      title: "status.pdf",
      documentId: "Libri/status.pdf",
      doc: makeDoc(240),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });

    let count = 0;
    const life = openLifetime();
    const status = createPdfStatus(view.state, { count: () => count }, life);
    const spy = vi.fn();
    status.subscribe(spy);

    expect(status.items()[0]?.text).toBe("pagina 1 di 240");

    // Doppio evento ann con lo stesso totale -> 0 notifiche
    view.state.emit("ann", null);
    view.state.emit("ann", null);
    expect(spy).not.toHaveBeenCalled();

    // Aggiunta annotazione -> 1 notifica
    count = 1;
    view.state.emit("ann", null);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(status.items()[0]?.text).toBe("pagina 1 di 240 · 1 annotazione");

    // Cambio pagina -> 1 notifica
    view.state.cur = 2;
    view.state.emit("page", 2);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(status.items()[0]?.text).toBe("pagina 3 di 240 · 1 annotazione");

    // Dopo life.close() nessuna notifica ulteriore
    life.close();
    count = 5;
    view.state.emit("ann", null);
    expect(spy).toHaveBeenCalledTimes(2);

    view.destroy();
  });
});
