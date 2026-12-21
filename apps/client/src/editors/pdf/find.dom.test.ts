// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PdfDoc, PdfTextItem, PdfTileHandle } from "./doc";
import { FIND_MAX_HITS, findFocus } from "./find";
import { mountPdfView } from "./view";

function makeSearchDoc(pagesText: readonly string[], y = 100): PdfDoc {
  const pages: [number, number][] = pagesText.map(() => [595, 842]);
  return {
    key: "find.pdf",
    state: "ready",
    error: "",
    pageCount: pagesText.length,
    pages,
    maxW: 595,
    outline: async () => [],
    async text(index: number): Promise<readonly PdfTextItem[]> {
      const s = pagesText[index] ?? "";
      if (!s) return [];
      return [{ s, x: 40, y, w: 200, h: 12, f: "r", eol: true, a: 0 }];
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

describe("editors/pdf/find", () => {
  it("trova risultati su più pagine, salta subito al primo, naviga con Enter/Shift+Enter e gestisce 2-step Escape", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const pages = Array.from({ length: 30 }, (_, i) =>
      i === 5 ? "Capitolo uno pagina chiave" : i === 18 ? "Altra pagina qui" : "Testo generico",
    );
    const view = mountPdfView(host, {
      title: "find.pdf",
      documentId: "Libri/find.pdf",
      doc: makeSearchDoc(pages),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });

    expect(findFocus(view.state)).toBe(true);
    expect(document.activeElement).toBe(view.state.els.findIn);

    // Avvia ricerca con Enter (senza aspettare il debounce)
    view.state.els.findIn.value = "pagina";
    view.state.els.findIn.dispatchEvent(new Event("input"));
    view.state.els.findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

    // Attende i tick di scansione
    await vi.waitFor(() => expect(view.state.els.hitsEl.textContent).toContain("2"));

    expect(view.state.cur).toBe(5);
    expect(view.state.els.hitsEl.textContent).toContain("1");
    expect(view.state.els.hitsEl.textContent).toContain("2");
    expect(view.state.els.hitsEl.dataset.none).toBeUndefined();

    // Enter -> secondo risultato (pagina 19, index 18)
    view.state.els.findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(view.state.cur).toBe(18);

    // Shift+Enter -> torna al primo (index 5)
    view.state.els.findIn.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true }),
    );
    expect(view.state.cur).toBe(5);

    // 1° Escape: svuota la query
    view.state.els.findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(view.state.els.findIn.value).toBe("");
    expect(view.state.els.hitsEl.hidden).toBe(true);

    // 2° Escape: fuoco torna alle pagine
    view.state.els.findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.activeElement).toBe(view.state.els.scroll);

    view.destroy();
  });

  it("porta in vista la parola trovata, non solo la cima della sua pagina", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const pages = Array.from({ length: 10 }, (_, i) => (i === 4 ? "in fondo alla pagina chiave" : "Testo"));
    const view = mountPdfView(host, {
      title: "find.pdf",
      documentId: "Libri/find.pdf",
      doc: makeSearchDoc(pages, 760),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    findFocus(view.state);
    view.state.els.findIn.value = "chiave";
    view.state.els.findIn.dispatchEvent(new Event("input"));
    view.state.els.findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));

    const box = view.state.layout.pages[4]!;
    const scale = box.width / 595;
    const ch = view.state.ch || view.state.els.scroll.clientHeight || 600;
    // La parola (a 760 pt) finisce a circa un quinto dall'alto della vista.
    const want = Math.min(box.top + 760 * scale - ch * 0.22, Math.max(0, view.state.layout.totalHeight - ch));
    // (il riquadro del segno parte un filo sopra la riga: tolleranza di pochi px)
    expect(Math.abs(view.state.els.scroll.scrollTop - want)).toBeLessThan(4);
    expect(view.state.els.scroll.scrollTop).toBeGreaterThan(box.top);
    view.destroy();
  });

  it("segnala 'nessuno' con data-none='true' quando la parola non esiste", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, {
      title: "find.pdf",
      documentId: "Libri/find.pdf",
      doc: makeSearchDoc(["Solo questo testo"]),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });

    view.state.els.findIn.value = "inesistente";
    view.state.els.findIn.dispatchEvent(new Event("input"));
    view.state.els.findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));

    expect(view.state.els.hitsEl.dataset.none).toBe("true");
    view.destroy();
  });

  it("uno spazio in fondo alla parola non ferma la ricerca a metà", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const pages = Array.from({ length: 240 }, (_, i) => (i === 2 || i === 200 ? "la barca" : "Testo"));
    const view = mountPdfView(host, {
      title: "find.pdf",
      documentId: "Libri/find.pdf",
      doc: makeSearchDoc(pages),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    const { findIn, hitsEl } = view.state.els;
    findIn.value = "barca";
    findIn.dispatchEvent(new Event("input"));
    findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    // Alla prima pausa la scansione ha visto solo l'inizio del documento.
    await vi.waitFor(() => expect(hitsEl.textContent).toContain("…"), { interval: 1 });
    findIn.value = "barca ";
    findIn.dispatchEvent(new Event("input"));

    await vi.waitFor(() => expect(hitsEl.textContent).not.toContain("…"));
    expect(hitsEl.textContent).toContain("2");
    view.destroy();
  });

  it("oltre il tetto si ferma e lo dice col più", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, {
      title: "find.pdf",
      documentId: "Libri/find.pdf",
      doc: makeSearchDoc(Array.from({ length: 5 }, () => "e ".repeat(FIND_MAX_HITS / 4))),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    const { findIn, hitsEl } = view.state.els;
    findIn.value = "e";
    findIn.dispatchEvent(new Event("input"));
    findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(hitsEl.textContent).toMatch(new RegExp(`${FIND_MAX_HITS}\\+$`)));
    view.destroy();
  });

  it("una parola nuova a metà scansione butta la ricerca vecchia", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const pages = Array.from({ length: 240 }, (_, i) => (i === 230 ? "faro" : "barca"));
    const view = mountPdfView(host, {
      title: "find.pdf",
      documentId: "Libri/find.pdf",
      doc: makeSearchDoc(pages),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    const { findIn, hitsEl } = view.state.els;
    const cerca = (parola: string): void => {
      findIn.value = parola;
      findIn.dispatchEvent(new Event("input"));
      findIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    };
    cerca("barca");
    await vi.waitFor(() => expect(hitsEl.textContent).toContain("…"), { interval: 1 });
    cerca("faro");
    await vi.waitFor(() => expect(view.state.cur).toBe(230));
    await vi.waitFor(() => expect(hitsEl.textContent).not.toContain("…"));
    expect(hitsEl.textContent).toContain("1");
    expect(hitsEl.textContent).not.toContain("239");
    view.destroy();
  });
});
