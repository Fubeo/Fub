// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { PdfDoc, PdfTileHandle } from "./doc";
import { attachDrawPaper } from "../spatial/tools/editor/carta";
import { openLifetime } from "../../ui/lifetime";
import { drawPaperTone, holdPaper, onPaperChange, pdfPaperNight, retoneAll, setPaperMode } from "./paper";
import { mountPdfView } from "./view";

function makeDoc(): PdfDoc {
  return {
    key: "paper.pdf",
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
  setPaperMode("sistema");
  delete (window as unknown as { __fub?: { pdfHour?: number } }).__fub;
  document.body.replaceChildren();
});

describe("editors/pdf/paper", () => {
  it("sceglie carta scura, chiara e orario (20-7) e aggiorna data-paper e la finestrella dello zoom", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, {
      title: "paper.pdf",
      documentId: "Libri/paper.pdf",
      doc: makeDoc(),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });

    // Apre la finestrella dello zoom: paper.ts appende switch e scelte carta
    view.state.els.zoomBtn.click();
    const sysSwitch = host.querySelector<HTMLButtonElement>("[data-zsys]");
    expect(sysSwitch).not.toBeNull();
    expect(sysSwitch!.getAttribute("aria-checked")).toBe("true");

    // Spegne 'Segue il tema' -> passa a 'orario'
    sysSwitch!.click();
    expect(sysSwitch!.getAttribute("aria-checked")).toBe("false");

    // Finge ora 21 -> carta scura ('notte')
    (window as unknown as { __fub?: { pdfHour?: number } }).__fub = { pdfHour: 21 };
    retoneAll();
    expect(pdfPaperNight()).toBe(true);
    expect(view.state.els.root.dataset.paper).toBe("notte");

    // Finge ora 11 -> carta chiara ('giorno')
    (window as unknown as { __fub?: { pdfHour?: number } }).__fub = { pdfHour: 11 };
    retoneAll();
    expect(pdfPaperNight()).toBe(false);
    expect(view.state.els.root.dataset.paper).toBe("giorno");

    // Sempre scura
    setPaperMode("scura");
    expect(pdfPaperNight()).toBe(true);
    expect(view.state.els.root.dataset.paper).toBe("notte");

    view.destroy();
  });

  it("il disegno segue la carta dei PDF: scura nel tema chiaro con la carta di notte, chiara di nuovo", () => {
    document.documentElement.dataset.theme = "light";
    const life = openLifetime();
    holdPaper(life);
    const root = document.createElement("div");
    attachDrawPaper({ root, source: { isNight: drawPaperTone, onChange: onPaperChange }, lifetime: life });
    setPaperMode("chiara");
    expect(root.dataset.carta).toBe("giorno");
    setPaperMode("scura");
    expect(root.dataset.carta).toBe("notte");
    expect(root.style.getPropertyValue("--draw-paper")).toBe("rgb(27 36 30)");
    setPaperMode("chiara");
    expect(root.dataset.carta).toBe("giorno");
    expect(root.style.getPropertyValue("--draw-paper")).toBe("");
    // Nel tema scuro la carta di notte la dà la pelle: niente sull'elemento.
    document.documentElement.dataset.theme = "dark";
    setPaperMode("scura");
    expect(root.dataset.carta).toBe("notte");
    expect(root.style.getPropertyValue("--draw-paper")).toBe("");
    expect(root.style.getPropertyValue("--draw-paper-edge")).toBe("");
    setPaperMode("chiara");
    life.close();
    setPaperMode("scura");
    expect(root.dataset.carta).toBe("giorno");
    delete document.documentElement.dataset.theme;
  });

  it("un PDF aperto dopo un cambio di tema prende la carta di adesso", () => {
    const paperOf = (): string | undefined => {
      const host = document.createElement("div");
      document.body.append(host);
      const view = mountPdfView(host, { title: "paper.pdf", documentId: "Libri/paper.pdf", doc: makeDoc(), annotations: null, openExternal: null, retry: () => {} });
      const paper = view.state.els.root.dataset.paper;
      view.destroy();
      return paper;
    };
    setPaperMode("sistema");
    document.documentElement.dataset.theme = "light";
    retoneAll();
    expect(paperOf()).toBe("giorno");
    document.documentElement.dataset.theme = "dark";
    expect(paperOf()).toBe("notte");
    delete document.documentElement.dataset.theme;
  });
});
