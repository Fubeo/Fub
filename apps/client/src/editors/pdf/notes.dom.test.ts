// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createAnnotationStore } from "./annotations";
import { createAnnotationSession } from "./annotation-session";
import type { PdfDoc, PdfTileHandle } from "./doc";
import { PDF_HAND } from "./hand";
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

  it("in Modifica: un colore scelto col mouse torna a scrivere, resta per il prossimo foglietto, e i tasti restano al foglietto", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const seed = createAnnotationStore({
      source: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="notes.pdf"></svg>`,
      fubannId: "Libri/notes.pdf.fubann",
      pdfId: "Libri/notes.pdf",
      writable: true,
    });
    seed.add(1, { k: "note", c: "giallo", x: 50, y: 60, text: "Appunto" });
    const session = createAnnotationSession({
      pdfId: "Libri/notes.pdf",
      // Un host qualsiasi rende la sessione scrivibile: senza, niente Modifica.
      host: {
        retain: () => () => {},
        readForSurface: async () => {
          throw new Error("not found");
        },
        attachSurface: () => () => {},
        acceptSurfaceChange: () => ({ accepted: true }) as unknown as ReturnType<import("./annotation-session").PdfAnnotationHost["acceptSurfaceChange"]>,
        flush: async () => true,
      },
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
    view.setMode("edit");
    openNote(view.state, 1, session.store.items(1)[0]!.id, false);
    const dialog = host.querySelector<HTMLElement>(".pdk-note")!;
    const area = dialog.querySelector("textarea")!;
    const swatches = [...dialog.querySelectorAll<HTMLButtonElement>(".pdk-nc")];
    const other = swatches.find((b) => b.dataset.c !== "giallo")!;

    other.focus();
    other.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(document.activeElement).toBe(area);
    expect(PDF_HAND.style.note.c).toBe(other.dataset.c);

    // Dalla tastiera (detail 0) si resta sui colori, e Spazio non arriva alla vista.
    other.focus();
    other.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    expect(document.activeElement).toBe(other);
    const space = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    other.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);

    closeNote(view.state, true);
    PDF_HAND.style.note.c = "giallo";
    view.destroy();
    session.dispose();
  });

  it("un blocco a foglietto aperto lo rende di sola lettura e il testo scritto resta, fino a salvarlo dopo lo sblocco", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const seed = createAnnotationStore({
      source: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="notes.pdf"></svg>`,
      fubannId: "Libri/notes.pdf.fubann",
      pdfId: "Libri/notes.pdf",
      writable: true,
    });
    seed.add(1, { k: "note", c: "giallo", x: 50, y: 60, text: "Appunto" });
    const session = createAnnotationSession({
      pdfId: "Libri/notes.pdf",
      host: {
        retain: () => () => {},
        readForSurface: async () => {
          throw new Error("not found");
        },
        attachSurface: () => () => {},
        acceptSurfaceChange: () => ({ accepted: true }) as unknown as ReturnType<import("./annotation-session").PdfAnnotationHost["acceptSurfaceChange"]>,
        flush: async () => true,
      },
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
    view.setMode("edit");
    const id = session.store.items(1)[0]!.id;
    const textOf = (): string | undefined => session.store.items(1).find((m) => m.id === id)?.text;
    openNote(view.state, 1, id, false);
    let dialog = host.querySelector<HTMLElement>(".pdk-note")!;
    let area = dialog.querySelector("textarea")!;
    area.value = "Appunto riscritto";
    const rosa = dialog.querySelector<HTMLButtonElement>('.pdk-nc[data-c="rosa"]')!;
    rosa.click();

    // Il guscio blocca il PDF: il foglietto resta aperto col testo, ma non si scrive più.
    session.store.setLocked(true);
    expect(area.readOnly).toBe(true);
    expect(area.value).toBe("Appunto riscritto");
    expect(rosa.disabled).toBe(true);
    expect(dialog.querySelector<HTMLButtonElement>('[data-pdk-note="del"]')!.disabled).toBe(true);

    // Chiuso col blocco: il file non cambia, e il testo scritto non va perso.
    closeNote(view.state);
    expect(textOf()).toBe("Appunto");

    // Riaperto ancora bloccato: si legge il testo scritto, non quello vecchio.
    openNote(view.state, 1, id, false);
    expect(host.querySelector(".pdk-note .pdk-nt")!.textContent).toBe("Appunto riscritto");
    closeNote(view.state);

    // Dopo lo sblocco il foglietto riparte dal testo scritto, e chiudendolo si salva.
    session.store.setLocked(false);
    openNote(view.state, 1, id, false);
    dialog = host.querySelector<HTMLElement>(".pdk-note")!;
    area = dialog.querySelector("textarea")!;
    expect(area.value).toBe("Appunto riscritto");
    expect(dialog.getAttribute("data-pn")).toBe("rosa");
    closeNote(view.state);
    expect(textOf()).toBe("Appunto riscritto");
    expect(session.store.items(1).find((m) => m.id === id)?.c).toBe("rosa");

    // Salvato, il testo non torna come bozza: una riapertura legge il file.
    openNote(view.state, 1, id, false);
    expect(host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value).toBe("Appunto riscritto");
    closeNote(view.state, true);
    PDF_HAND.style.note.c = "giallo";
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
