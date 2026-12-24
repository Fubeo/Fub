// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n/strings";
import { openLifetime } from "../../ui/lifetime";
import { createAnnotationSession } from "./annotation-session";
import type { PdfDoc, PdfTileHandle } from "./doc";
import type { PdfOutlineItem } from "../media/pdf-engine";
import {
  activeOutlineIndex,
  createPdfPanels,
  formatPdfDimensions,
  PDF_INFO_PANEL_ID,
  PDF_NOTES_PANEL_ID,
  PDF_OUTLINE_PANEL_ID,
} from "./outline";
import { layoutView } from "./pages";
import { mountPdfView } from "./view";

function makeDoc(
  pages: [number, number][],
  outlineItems: PdfOutlineItem[],
  state: PdfDoc["state"] = "ready",
): PdfDoc {
  return {
    key: "test.pdf",
    state,
    error: state === "failed" ? "corrotto" : "",
    pageCount: pages.length,
    pages,
    maxW: pages[0]?.[0] ?? 595,
    outline: async () => outlineItems,
    text: async () => [],
    tile(): PdfTileHandle {
      return { promise: Promise.resolve(null), cancel: () => {} };
    },
    subscribe: () => () => {},
    release: () => {},
  };
}

function wrapBox(id: string): { box: HTMLElement; host: HTMLElement; badge: HTMLElement } {
  const box = document.createElement("section");
  box.className = "box";
  box.dataset.box = id;
  const head = document.createElement("header");
  head.className = "box-h";
  const badge = document.createElement("span");
  badge.className = "box-n";
  head.append(badge);
  const host = document.createElement("div");
  host.className = "box-b";
  box.append(head, host);
  document.body.append(box);
  return { box, host, badge };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("editors/pdf/outline (T15 riquadri del margine)", () => {
  it("formatPdfDimensions riconosce A4 e altri formati in millimetri", () => {
    expect(formatPdfDimensions(595, 842)).toBe("210 × 297 mm · A4");
    expect(formatPdfDimensions(420, 595)).toBe("148 × 210 mm");
  });

  it("activeOutlineIndex individua la voce della pagina corrente", () => {
    const rows = [
      { title: "Cap 1", page: 1, depth: 0 },
      { title: "Sez 1.1", page: 3, depth: 1 },
      { title: "Cap 2", page: 7, depth: 0 },
    ];
    expect(activeOutlineIndex(rows, 1)).toBe(0);
    expect(activeOutlineIndex(rows, 5)).toBe(1);
    expect(activeOutlineIndex(rows, 9)).toBe(2);
  });

  it("mostra Indice, Annotazioni e Proprietà del documento e aggiorna live su page e ann", async () => {
    const hostEl = document.createElement("div");
    document.body.append(hostEl);
    const doc = makeDoc(
      [
        [595, 842],
        [595, 842],
        [595, 842],
        [595, 842],
      ],
      [
        {
          title: "Introduzione",
          page: 1,
          items: [{ title: "Contesto", page: 2, items: [] }],
        },
        { title: "Fuori intervallo", page: 99, items: [] },
        { title: "Conclusione", page: 4, items: [] },
      ],
    );
    const session = createAnnotationSession({
      pdfId: "Libri/Manuale.pdf",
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
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="Manuale.pdf"></svg>',
      pageSize: () => [595, 842],
    });
    const view = mountPdfView(hostEl, {
      title: "Manuale.pdf",
      documentId: "Libri/Manuale.pdf",
      doc,
      annotations: session,
      openExternal: null,
      retry: () => {},
    });
    layoutView(view.state);

    const life = openLifetime();
    const panels = createPdfPanels({ getState: () => view.state, onReady: () => () => {} }, life);
    expect(panels.list().map((p) => p.id)).toEqual([
      PDF_OUTLINE_PANEL_ID,
      PDF_NOTES_PANEL_ID,
      PDF_INFO_PANEL_ID,
    ]);
    expect(panels.covers).toContain("outline");

    // 1. Indice
    const olBox = wrapBox(PDF_OUTLINE_PANEL_ID);
    const stopOl = panels.list()[0]!.mount(olBox.host);
    await new Promise((r) => setTimeout(r, 0));
    const olRows = [...olBox.host.querySelectorAll<HTMLButtonElement>(".pdv-box-row")];
    // La voce fuori intervallo (pagina 99) viene ignorata.
    expect(olRows).toHaveLength(3);
    expect(olBox.badge.textContent).toBe("3");
    expect(olRows[0]!.getAttribute("aria-current")).toBe("true");
    expect(olRows[1]!.dataset.depth).toBe("1");

    // Clic su «Conclusione» (pagina 4) porta alla pagina 4 e sposta aria-current
    olRows[2]!.click();
    expect(view.state.cur).toBe(3);
    expect(olRows[2]!.getAttribute("aria-current")).toBe("true");
    expect(olRows[0]!.getAttribute("aria-current")).toBeNull();

    // 2. Annotazioni (vuoto -> aggiunto un foglietto e un tratto)
    const notesBox = wrapBox(PDF_NOTES_PANEL_ID);
    const stopNotes = panels.list()[1]!.mount(notesBox.host);
    expect(notesBox.host.querySelector(".pdv-box-empty")?.textContent).toContain("Nessuna annotazione.");

    // 3. Proprietà del documento
    const infoBox = wrapBox(PDF_INFO_PANEL_ID);
    const stopInfo = panels.list()[2]!.mount(infoBox.host);
    const infoText = () => infoBox.host.textContent ?? "";
    expect(infoText()).toContain("4");
    expect(infoText()).toContain("210 × 297 mm · A4");
    expect(infoText()).toContain("Manuale.pdf");
    expect(infoText()).toContain("Libri");

    // Aggiungi annotazioni nello store -> entrambi i riquadri si aggiornano
    session.store.add(2, { k: "note", c: "giallo", x: 100, y: 200, text: "Nota importante" });
    session.store.add(2, { k: "pen", c: "#d14343", s: 2, pts: [20, 40, 80, 90] });
    expect(notesBox.badge.textContent).toBe("2");
    expect(notesBox.host.querySelector(".pdv-box-sub")?.textContent).toContain("Pagina 2");
    const noteRows = [...notesBox.host.querySelectorAll<HTMLButtonElement>(".pdv-box-row")];
    expect(noteRows).toHaveLength(2);
    expect(noteRows[0]!.textContent).toContain("Nota importante");
    expect(noteRows[1]!.textContent).toContain("Penna");

    // Clic su una riga di annotazione porta alla pagina 2
    noteRows[0]!.click();
    expect(view.state.cur).toBe(1);

    // Proprietà mostra 2 annotazioni
    expect(infoBox.host.querySelectorAll(".pdv-box-kv")[2]?.textContent).toContain("2");

    stopOl();
    stopNotes();
    stopInfo();
    life.close();
    view.destroy();
    session.dispose();
  });

  it("limita un sommario di 2000 voci a PDF_OUTLINE_LIMIT (500) e mostra gli stati loading/failed", async () => {
    const life = openLifetime();
    // Stato loading (prima che la vista sia pronta)
    const loadingPanels = createPdfPanels({ getState: () => null, onReady: () => () => {} }, life);
    const box = wrapBox(PDF_OUTLINE_PANEL_ID);
    const stopLoading = loadingPanels.list()[0]!.mount(box.host);
    expect(box.host.textContent).toContain("Apro il documento…");
    stopLoading();

    // Sommario di 2000 voci
    const hostEl = document.createElement("div");
    document.body.append(hostEl);
    const many: PdfOutlineItem[] = Array.from({ length: 2000 }, (_, i) => ({
      title: `Voce ${i + 1}`,
      page: 1,
      items: [],
    }));
    const doc = makeDoc([[595, 842]], many);
    const view = mountPdfView(hostEl, {
      title: "radice.pdf",
      documentId: "radice.pdf",
      doc,
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    const panels = createPdfPanels({ getState: () => view.state, onReady: () => () => {} }, life);
    const olBox = wrapBox(PDF_OUTLINE_PANEL_ID);
    const stopOl = panels.list()[0]!.mount(olBox.host);
    await new Promise((r) => setTimeout(r, 0));
    expect(olBox.host.querySelectorAll(".pdv-box-row")).toHaveLength(500);

    // Cartella alla radice -> «Vault»
    const infoBox = wrapBox(PDF_INFO_PANEL_ID);
    const stopInfo = panels.list()[2]!.mount(infoBox.host);
    expect(infoBox.host.textContent).toContain("Vault");

    stopOl();
    stopInfo();
    life.close();
    view.destroy();
  });

  it("in un indice fuori ordine vale la voce più vicina sopra la pagina, e finché si legge non dice «nessun indice»", async () => {
    const rows = [
      { title: "Appendice", page: 10, depth: 0 },
      { title: "Capitolo", page: 3, depth: 0 },
    ];
    expect(activeOutlineIndex(rows, 4)).toBe(1);
    expect(activeOutlineIndex(rows, 11)).toBe(0);

    const hostEl = document.createElement("div");
    document.body.append(hostEl);
    let answer = (_items: PdfOutlineItem[]): void => {};
    const doc: PdfDoc = { ...makeDoc([[595, 842]], []), outline: () => new Promise((resolve) => (answer = resolve)) };
    const view = mountPdfView(hostEl, { title: "a.pdf", documentId: "a.pdf", doc, annotations: null, openExternal: null, retry: () => {} });
    const life = openLifetime();
    const panel = createPdfPanels({ getState: () => view.state, onReady: () => () => {} }, life).list()[0]!;
    const { host } = wrapBox(panel.id);
    const stop = panel.mount(host);
    expect(host.textContent).toContain(t("pdf.box.loading"));
    answer([]);
    await vi.waitFor(() => expect(host.textContent).toContain(t("pdf.box.outline.empty")));
    if (typeof stop === "function") stop();
    life.close();
    view.destroy();
  });
});
