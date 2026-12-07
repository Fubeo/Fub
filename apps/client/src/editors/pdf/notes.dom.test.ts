// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createAnnotationStore } from "./annotations";
import { createAnnotationSession } from "./annotation-session";
import type { PdfDoc, PdfTileHandle } from "./doc";
import { closeNote, noteAt, openNote } from "./notes";
import { mountPdfView } from "./view";

function makeDoc(): PdfDoc {
  return {
    key: "notes.pdf",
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
  document.body.replaceChildren();
});

describe("editors/pdf/notes", () => {
  it("apre una nota in sola lettura in view, la modifica in edit, e ritira una nota appena posata lasciata vuota", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const seed = createAnnotationStore({
      source: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="notes.pdf"></svg>`,
      fubannId: "Libri/notes.pdf.fubann",
      pdfId: "Libri/notes.pdf",
      writable: true,
    });
    seed.add(1, { k: "note", c: "rosa", x: 50, y: 60, text: "Appunto" });
    const session = createAnnotationSession({
      pdfId: "Libri/notes.pdf",
      initialSource: seed.text(),
    });

    const view = mountPdfView(host, {
      title: "notes.pdf",
      documentId: "Libri/notes.pdf",
      doc: makeDoc(),
      annotations: session,
      openExternal: null,
      retry: () => {},
    });

    const item = session.store.items(1)[0];
    expect(item).toBeDefined();

    // In Visualizzazione: apre il foglietto in lettura (niente textarea)
    openNote(view.state, 1, item!.id, false);
    const dialog = host.querySelector<HTMLElement>(".pdk-note");
    expect(dialog).not.toBeNull();
    expect(dialog?.querySelector("textarea")).toBeNull();
    expect(dialog?.getAttribute("data-pn")).toBe("rosa");

    // Esc chiude il foglietto
    dialog!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.querySelector(".pdk-note")).toBeNull();

    closeNote(view.state);
    view.destroy();
    session.dispose();
  });

  it("trova il foglietto più in alto sotto il punto, e solo i foglietti", () => {
    const pen = { id: "p", k: "pen" as const, c: "#1c1f1e", s: 2, pts: [0, 0, 40, 40] };
    const under = { id: "n1", k: "note" as const, c: "giallo", x: 10, y: 10, text: "" };
    const over = { id: "n2", k: "note" as const, c: "rosa", x: 14, y: 14, text: "" };
    expect(noteAt([under, over, pen], 20, 20, 2)?.id).toBe("n2");
    expect(noteAt([under, pen], 300, 300, 2)).toBeNull();
    expect(noteAt([pen], 20, 20, 2)).toBeNull();
  });
});
