// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { PdfDoc, PdfTileHandle } from "./doc";
import { PDF_PT } from "./doc";
import { anchorAt, type PdfAnchor } from "./layout";
import { mountPdfView } from "./view";
import { sliderToZoom, zoomTo, zoomToSlider } from "./zoom";

function makeDoc(): PdfDoc {
  return {
    key: "zoom.pdf",
    state: "ready",
    error: "",
    pageCount: 5,
    pages: Array.from({ length: 5 }, () => [595, 842] as [number, number]),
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

describe("editors/pdf/zoom", () => {
  it("mappa in modo invertibile scala <-> cursore logaritmico", () => {
    const z = 2 * PDF_PT;
    const t = zoomToSlider(z);
    expect(sliderToZoom(t)).toBeCloseTo(z, 3);
  });

  it("Spazio e frecce su/giù su un pulsante restano al pulsante; sulle pagine restano al browser", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, {
      title: "zoom.pdf",
      documentId: "Libri/zoom.pdf",
      doc: makeDoc(),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    const onButton = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    view.state.els.zoomBtn.dispatchEvent(onButton);
    expect(onButton.defaultPrevented).toBe(false);
    const down = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
    view.state.els.zoomBtn.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);

    const onPages = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    view.state.els.scroll.dispatchEvent(onPages);
    expect(onPages.defaultPrevented).toBe(false);
    view.destroy();
  });

  it("apre la finestrella dello zoom, cambia adattamento/tacca, risponde a Ctrl+/- e si chiude con Esc", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, {
      title: "zoom.pdf",
      documentId: "Libri/zoom.pdf",
      doc: makeDoc(),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });

    const zoomBtn = view.state.els.zoomBtn;
    zoomBtn.click();
    const pop = host.querySelector<HTMLElement>(".pdv-zp");
    expect(pop).not.toBeNull();
    expect(zoomBtn.getAttribute("aria-expanded")).toBe("true");

    // Clic sulla tacca 200 %
    const tick200 = pop!.querySelector<HTMLButtonElement>('[data-zto="200"]');
    expect(tick200).not.toBeNull();
    tick200!.click();
    expect(zoomBtn.textContent).toBe("200 %");

    // Adatta alla larghezza
    const fitW = pop!.querySelector<HTMLButtonElement>('[data-zm="width"]');
    fitW!.click();
    expect(view.state.fit).toBe("width");

    // Esc chiude la finestrella e ridà il fuoco al pulsante
    pop!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.querySelector(".pdv-zp")).toBeNull();
    expect(zoomBtn.getAttribute("aria-expanded")).toBe("false");

    // Ctrl + aumenta lo zoom
    const before = view.state.zoom;
    view.state.els.root.dispatchEvent(new KeyboardEvent("keydown", { key: "+", ctrlKey: true, bubbles: true }));
    expect(view.state.zoom).toBeGreaterThan(before);

    // Ctrl 0 riporta al 100 %, come nel simulatore (non all'adattamento)
    view.state.els.root.dispatchEvent(new KeyboardEvent("keydown", { key: "0", ctrlKey: true, bubbles: true }));
    expect(zoomBtn.textContent).toBe("100 %");
    expect(view.state.fit).toBe("none");

    // zoomTo diretto (per l'astuccio)
    zoomTo(view.state, 1.5 * PDF_PT, 200, 150);
    expect(zoomBtn.textContent).toBe("150 %");

    view.destroy();
  });

  it("lo zoom tiene fermo il punto sotto il puntatore", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, { title: "zoom.pdf", documentId: "Libri/zoom.pdf", doc: makeDoc(), annotations: null, openExternal: null, retry: () => {} });
    const { state } = view;
    state.els.scroll.scrollTop = 900;
    const under = (): PdfAnchor =>
      anchorAt(state.layout, state.els.scroll.scrollLeft, state.els.scroll.scrollTop, 300, 250, state.cw);
    const before = under();
    zoomTo(state, state.zoom * 2, 300, 250);
    const after = under();
    expect(after.page).toBe(before.page);
    expect(after.ry).toBeCloseTo(before.ry, 2);
    expect(after.rx).toBeCloseTo(before.rx, 2);
    view.destroy();
  });
});
