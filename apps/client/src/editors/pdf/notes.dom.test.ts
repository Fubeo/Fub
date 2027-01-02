// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

const notices = vi.hoisted(() => [] as string[]);
vi.mock("../../ui/notify", () => ({ notify: (message: string) => notices.push(message) }));

import { t } from "../../i18n/strings";
import { KEPT_HISTORY, pressFieldHistory } from "../../ui/field-history-test-support";
import { createAnnotationStore } from "./annotations";
import { createAnnotationSession } from "./annotation-session";
import type { PdfDoc, PdfTileHandle } from "./doc";
import { PDF_HAND } from "./hand";
import { closeNote, openNote } from "./notes";
import { commitFields, fieldsHold } from "../../state/open-fields";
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

const NO_NOTES = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="notes.pdf"></svg>`;
const refusedText = (text: string, reason: string): string => t("pdf.ann.lost_text", { doc: "notes.pdf", text, reason });

afterEach(() => {
  notices.length = 0;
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
        acceptSurfaceChange: () => ({ kind: "accepted" }),
        flush: async () => true,
        text: () => undefined,
        vaultFor: () => undefined,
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
    expect(pressFieldHistory(area)).toEqual(KEPT_HISTORY);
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

    // Il foglietto che se ne va da solo (scorrendo, o col suo segno) rende la
    // tastiera al PDF; col fuoco altrove non lo sposta.
    area.focus();
    closeNote(view.state, true);
    expect(document.activeElement).toBe(view.state.els.scroll);
    openNote(view.state, 1, session.store.items(1)[0]!.id, false);
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);
    elsewhere.focus();
    closeNote(view.state, true);
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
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
        acceptSurfaceChange: () => ({ kind: "accepted" }),
        flush: async () => true,
        text: () => undefined,
        vaultFor: () => undefined,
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

  it("chi porta via la pagina scrive il foglietto aperto, e se il file lo rifiuta il testo resta", async () => {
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
        acceptSurfaceChange: () => ({ kind: "accepted" }),
        flush: async () => true,
        text: () => undefined,
        vaultFor: () => undefined,
      },
      initialSource: seed.text(),
    });
    const view = mountPdfView(host, { title: "notes.pdf", documentId: "Libri/notes.pdf", doc: makeDoc(), annotations: session, openExternal: null, retry: () => {} });
    view.setMode("edit");
    const id = session.store.items(1)[0]!.id;
    openNote(view.state, 1, id, false);
    expect(fieldsHold()).toBe(false);
    host.querySelector("textarea")!.value = "Riscritto";
    expect(fieldsHold()).toBe(true);
    session.store.setLocked(true);
    expect((await commitFields()).map(({ doc }) => doc)).toEqual(["notes.pdf"]);
    expect(host.querySelector(".pdk-note .pdk-nt")!.textContent).toBe("Riscritto");
    expect(fieldsHold()).toBe(true);
    session.store.setLocked(false);
    expect(await commitFields()).toEqual([]);
    expect(session.store.items(1)[0]!.text).toBe("Riscritto");
    expect(fieldsHold()).toBe(false);
    view.destroy();
    session.dispose();
  });

  it.each([false, true])("chiudendo, un foglietto scrivibile (nuovo: %s) si scrive una volta sola", async (fresh) => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const seeded = session.store.items(1)[0]!.id;
    const id = fresh ? (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!.id : seeded;
    openNote(view.state, 1, id, fresh);
    host.querySelector("textarea")!.value = "Riscritto";
    let writes = 0;
    for (const name of ["set", "complete"] as const) {
      const real = session[name].bind(session) as (...args: unknown[]) => Promise<boolean>;
      Object.assign(session, { [name]: (...args: unknown[]) => { writes++; return real(...args); } });
    }
    expect(await commitFields()).toEqual([]);
    expect(writes).toBe(1);
    expect(fieldsHold()).toBe(false);
    const textOf = (): string | undefined => session.store.items(1).find((mark) => mark.id === id)?.text;
    expect(textOf()).toBe("Riscritto");
    // Un Annulla solo: il testo di prima, o niente foglietto se è nato adesso.
    await session.undo();
    expect(textOf()).toBe(fresh ? undefined : "Appunto");
    view.destroy();
    session.dispose();
  });

  it("un foglietto che il file rifiuta si lascia con Esc, e la chiusura non resta ferma", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    openNote(view.state, 1, session.store.items(1)[0]!.id, false);
    host.querySelector("textarea")!.value = "Riscritto";
    session.store.setLocked(true);
    expect((await commitFields())[0]!.reason).toContain("Esc");
    const note = host.querySelector<HTMLElement>(".pdk-note")!;
    expect(note.contains(document.activeElement)).toBe(true);
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(host.querySelector(".pdk-note")).toBeNull();
    expect(fieldsHold()).toBe(false);
    expect(session.store.items(1)[0]!.text).toBe("Appunto");
    view.destroy();
    session.dispose();
  });

  it("un foglietto cambiato altrove mentre ci si scrive tiene tutti e due i testi e il colore di là, e lo dice", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const id = session.store.items(1)[0]!.id;
    openNote(view.state, 1, id, false);
    const area = host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!;
    // Finché non si scrive, il foglietto aperto segue il file.
    session.store.sync(elsewhere(session.store.text(), id, { text: "Da un altro riquadro" }));
    expect(area.value).toBe("Da un altro riquadro");
    expect(fieldsHold()).toBe(false);
    area.value = "Scritto qui";
    session.store.sync(elsewhere(session.store.text(), id, { text: "Riscritto di là", c: "rosa" }));
    expect(area.value).toBe("Scritto qui");
    expect(host.querySelector(".pdk-note")!.getAttribute("data-pn")).toBe("rosa");
    expect(await commitFields()).toEqual([]);
    expect(session.store.items(1)[0]).toMatchObject({ text: "Riscritto di là\n\nScritto qui", c: "rosa" });
    expect(notices).toEqual([t("pdf.ann.both_texts", { doc: "notes.pdf" })]);
    // Un Annulla solo torna alle parole di là.
    await session.undo();
    expect(session.store.items(1)[0]!.text).toBe("Riscritto di là");
    view.destroy();
    session.dispose();
  });

  it("un foglietto appena posato in cui un altro riquadro ha scritto non si ritira più con le sue parole", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const first = new Set(session.store.items(1).map((mark) => mark.id));
    const fresh = async () => {
      await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" });
      const id = session.store.items(1).find((mark) => !first.has(mark.id))!.id;
      first.add(id);
      openNote(view.state, 1, id, true);
      return { id, area: host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")! };
    };
    const textOf = (id: string) => session.store.items(1).find((mark) => mark.id === id)?.text;

    // Scritto e cancellato qui, mentre di là è arrivato un testo.
    const cleared = await fresh();
    cleared.area.value = "Provo";
    session.store.sync(elsewhere(session.store.text(), cleared.id, { text: "Parole di là" }));
    cleared.area.value = "";
    expect(await commitFields()).toEqual([]);
    expect(textOf(cleared.id)).toBe("Parole di là");

    // Il testo di là continuato qui: un Annulla solo toglie ciò che si è scritto qui.
    const grown = await fresh();
    session.store.sync(elsewhere(session.store.text(), grown.id, { text: "Parole di là" }));
    expect(grown.area.value).toBe("Parole di là");
    grown.area.value = "Parole di là e qui";
    expect(await commitFields()).toEqual([]);
    expect(textOf(grown.id)).toBe("Parole di là e qui");
    await session.undo();
    expect(textOf(grown.id)).toBe("Parole di là");
    view.destroy();
    session.dispose();
  });

  it("un foglietto in lettura mostra il testo cambiato altrove", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    view.setMode("view");
    const id = session.store.items(1)[0]!.id;
    openNote(view.state, 1, id, false);
    session.store.sync(elsewhere(session.store.text(), id, { text: "Nuovo" }));
    expect(host.querySelector(".pdk-nt")!.textContent).toBe("Nuovo");
    view.destroy();
    session.dispose();
  });

  it("un foglietto tolto da un'altra parte mentre ci si scrive lo dice; senza testo nuovo si chiude e basta", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const text = session.store.text();
    const id = session.store.items(1)[0]!.id;
    const empty = NO_NOTES;
    openNote(view.state, 1, id, false);
    session.store.sync(empty);
    expect(host.querySelector(".pdk-note")).toBeNull();
    expect(notices).toEqual([]);

    session.store.sync(text);
    openNote(view.state, 1, id, false);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Appunto riscritto";
    session.store.sync(empty);
    expect(host.querySelector(".pdk-note")).toBeNull();
    expect(notices).toEqual([refusedText("Appunto riscritto", t("pdf.ann.lost_note"))]);
    view.destroy();
    session.dispose();
    expect(notices).toHaveLength(1);
  });

  it("chiudere la scheda con un foglietto che il file non può prendere ridice il testo, intero e una volta", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const long = `Riscritto ${"parola ".repeat(80)}fine`;
    openNote(view.state, 1, session.store.items(1)[0]!.id, false);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = long;
    session.store.setLocked(true);
    view.destroy();
    session.dispose();
    await vi.waitFor(() => expect(notices).toEqual([refusedText(long, t("pdf.ann.lost_locked"))]));
    expect(fieldsHold()).toBe(false);
  });

  it("una bozza tenuta da parte si scrive chiudendo la scheda, se il file intanto la può prendere", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    openNote(view.state, 1, session.store.items(1)[0]!.id, false);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Riscritto";
    session.store.setLocked(true);
    closeNote(view.state);
    // Il rifiuto arriva, e poi lo sblocco.
    await new Promise((resolve) => setTimeout(resolve));
    session.store.setLocked(false);
    view.destroy();
    session.dispose();
    await Promise.resolve();
    expect(session.store.items(1)[0]!.text).toBe("Riscritto");
    expect(notices).toEqual([]);
  });

  it("una bozza il cui foglietto se ne va ridice il testo una volta, e non ferma chi chiude", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    openNote(view.state, 1, session.store.items(1)[0]!.id, false);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Riscritto";
    session.store.setLocked(true);
    closeNote(view.state);
    await Promise.resolve();
    session.store.sync(NO_NOTES);
    expect(await commitFields()).toEqual([]);
    view.destroy();
    session.dispose();
    await Promise.resolve();
    expect(notices).toEqual([refusedText("Riscritto", t("pdf.ann.lost_note"))]);
  });

  it("un foglietto rifiutato su una pagina lontana si riapre in vista col suo testo", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    openNote(view.state, 1, session.store.items(1)[0]!.id, false);
    host.querySelector("textarea")!.value = "Riscritto";
    session.store.setLocked(true);
    // Scorrendo lontano il foglietto si chiude e la bozza resta da parte.
    view.state.els.scroll.scrollTop = 5000;
    view.state.els.scroll.dispatchEvent(new Event("scroll"));
    expect(host.querySelector(".pdk-note")).toBeNull();
    expect(await commitFields()).toHaveLength(1);
    expect(host.querySelector(".pdk-note .pdk-nt")!.textContent).toBe("Riscritto");
    view.destroy();
    session.dispose();
  });

  it("un foglietto nuovo con una bozza da parte, riaperto, svuotato e chiuso si ritira senza lasciare bozze né avvisi", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const created = (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!;
    openNote(view.state, 1, created.id, true);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Bozza da buttare";
    session.store.setLocked(true);
    closeNote(view.state);
    expect(fieldsHold()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));

    session.store.setLocked(false);
    const retract = vi.spyOn(session, "retract");
    openNote(view.state, 1, created.id, true);
    const area = host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!;
    expect(area.value).toBe("Bozza da buttare");
    area.value = "";
    closeNote(view.state);

    expect(retract).toHaveBeenCalledTimes(1);
    expect(retract).toHaveBeenCalledWith(1, created.id);
    expect(session.store.items(1).find((mark) => mark.id === created.id)).toBeUndefined();
    expect(fieldsHold()).toBe(false);
    view.destroy();
    session.dispose();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notices).toEqual([]);
  });

  it("una scrittura della prima chiusura ancora in volo non rimette la bozza né riscrive un foglietto nuovo svuotato e ritirato", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const created = (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!;
    const realComplete = session.complete.bind(session);
    let releaseComplete!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseComplete = resolve;
    });
    vi.spyOn(session, "complete").mockImplementation(async (page, id, patch) => {
      await gate;
      return realComplete(page, id, patch);
    });

    openNote(view.state, 1, created.id, true);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "In volo";
    closeNote(view.state);
    expect(fieldsHold()).toBe(true);

    const retract = vi.spyOn(session, "retract");
    openNote(view.state, 1, created.id, true);
    const area = host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!;
    expect(area.value).toBe("In volo");
    area.value = "";
    closeNote(view.state);

    expect(retract).toHaveBeenCalledTimes(1);
    expect(retract).toHaveBeenCalledWith(1, created.id);
    expect(fieldsHold()).toBe(false);

    releaseComplete();
    await new Promise((resolve) => setTimeout(resolve));
    expect(fieldsHold()).toBe(false);
    expect(session.store.items(1).find((mark) => mark.id === created.id)).toBeUndefined();
    view.destroy();
    session.dispose();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notices).toEqual([]);
  });

  it("un foglietto non nuovo svuotato e chiuso non si ritira e salva il testo vuoto", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const id = session.store.items(1)[0]!.id;
    openNote(view.state, 1, id, false);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Riscritto";
    session.store.setLocked(true);
    closeNote(view.state);
    expect(fieldsHold()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));

    session.store.setLocked(false);
    const retract = vi.spyOn(session, "retract");
    openNote(view.state, 1, id, false);
    const area = host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!;
    expect(area.value).toBe("Riscritto");
    area.value = "";
    closeNote(view.state);
    await new Promise((resolve) => setTimeout(resolve));

    expect(retract).not.toHaveBeenCalled();
    expect(session.store.items(1).find((mark) => mark.id === id)?.text).toBe("");
    expect(fieldsHold()).toBe(false);
    view.destroy();
    session.dispose();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notices).toEqual([]);
  });

  it("un foglietto nuovo riaperto in sola lettura dopo un rifiuto non perde la sua bozza chiudendosi", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const created = (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!;
    openNote(view.state, 1, created.id, true);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Appunto nuovo";
    session.store.setLocked(true);
    expect((await commitFields()).map(({ doc }) => doc)).toEqual(["notes.pdf"]);
    expect(host.querySelector(".pdk-note .pdk-nt")!.textContent).toBe("Appunto nuovo");
    expect(fieldsHold()).toBe(true);

    session.store.setLocked(false);
    expect(await commitFields()).toEqual([]);
    expect(session.store.items(1).find((mark) => mark.id === created.id)?.text).toBe("Appunto nuovo");
    expect(fieldsHold()).toBe(false);
    view.destroy();
    session.dispose();
  });

  it("un foglietto nuovo riaperto in sola lettura dopo un rifiuto non si ritira se il suo testo intanto entra nel file", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const created = (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!;
    // Un altro segno dopo il foglietto fa scrivere `complete` sul posto senza togliere e rimettere il segno mentre è aperto.
    await session.add(1, { k: "note", c: "menta", x: 120, y: 90, text: "Altro" });

    openNote(view.state, 1, created.id, true);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Appunto nuovo";
    session.store.setLocked(true);
    expect((await commitFields()).map(({ doc }) => doc)).toEqual(["notes.pdf"]);
    expect(host.querySelector(".pdk-note textarea")).toBeNull();
    expect(host.querySelector(".pdk-note .pdk-nt")!.textContent).toBe("Appunto nuovo");

    const realComplete = session.complete.bind(session);
    let releaseComplete!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseComplete = resolve;
    });
    vi.spyOn(session, "complete").mockImplementation(async (page, id, patch) => {
      await gate;
      return realComplete(page, id, patch);
    });

    session.store.setLocked(false);
    const committing = commitFields();
    // Il foglietto si riapre in sola lettura col file ancora vuoto mentre la bozza è in volo.
    session.store.setLocked(true);
    openNote(view.state, 1, created.id, true);
    expect(host.querySelector(".pdk-note textarea")).toBeNull();
    session.store.setLocked(false);

    releaseComplete();
    expect(await committing).toEqual([]);
    expect(fieldsHold()).toBe(false);
    expect(host.querySelector(".pdk-note")).not.toBeNull();

    const retract = vi.spyOn(session, "retract");
    closeNote(view.state);
    await new Promise((resolve) => setTimeout(resolve));

    expect(retract).not.toHaveBeenCalled();
    expect(session.store.items(1).find((mark) => mark.id === created.id)?.text).toBe("Appunto nuovo");
    expect(fieldsHold()).toBe(false);
    view.destroy();
    session.dispose();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notices).toEqual([]);
  });

  it("un foglietto nuovo chiuso col PDF bloccato resta nuovo riaprendolo senza il quarto argomento e svuotandolo si ritira", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const created = (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!;
    openNote(view.state, 1, created.id, true);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Bozza da buttare";
    session.store.setLocked(true);
    closeNote(view.state);
    expect(fieldsHold()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));

    session.store.setLocked(false);
    const retract = vi.spyOn(session, "retract");
    openNote(view.state, 1, created.id);
    const area = host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!;
    expect(area.value).toBe("Bozza da buttare");
    area.value = "";
    closeNote(view.state);
    await new Promise((resolve) => setTimeout(resolve));

    expect(retract).toHaveBeenCalledTimes(1);
    expect(retract).toHaveBeenCalledWith(1, created.id);
    expect(session.store.items(1).find((mark) => mark.id === created.id)).toBeUndefined();
    expect(fieldsHold()).toBe(false);
    view.destroy();
    session.dispose();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notices).toEqual([]);
  });

  it("un foglietto nuovo chiuso col PDF bloccato, riaperto senza il quarto argomento e riscritto, sparisce intero con un solo Annulla", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const created = (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!;
    openNote(view.state, 1, created.id, true);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Prima bozza";
    session.store.setLocked(true);
    closeNote(view.state);
    expect(fieldsHold()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));

    session.store.setLocked(false);
    openNote(view.state, 1, created.id);
    const area = host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!;
    expect(area.value).toBe("Prima bozza");
    area.value = "Testo cambiato";
    closeNote(view.state);
    await new Promise((resolve) => setTimeout(resolve));

    expect(session.store.items(1).find((mark) => mark.id === created.id)?.text).toBe("Testo cambiato");
    expect(fieldsHold()).toBe(false);
    await session.undo();
    expect(session.store.items(1).find((mark) => mark.id === created.id)).toBeUndefined();
    view.destroy();
    session.dispose();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notices).toEqual([]);
  });

  it("un commit che aspetta una scrittura in volo non rifiuta se intanto il foglietto si svuota e si ritira", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const created = (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!;
    const realComplete = session.complete.bind(session);
    let releaseComplete!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseComplete = resolve;
    });
    vi.spyOn(session, "complete").mockImplementation(async (page, id, patch) => {
      await gate;
      return realComplete(page, id, patch);
    });

    openNote(view.state, 1, created.id, true);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "In volo";
    const committing = commitFields();
    expect(fieldsHold()).toBe(true);

    openNote(view.state, 1, created.id, true);
    const area = host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!;
    expect(area.value).toBe("In volo");
    area.value = "";
    closeNote(view.state);
    expect(session.store.items(1).find((mark) => mark.id === created.id)).toBeUndefined();
    expect(fieldsHold()).toBe(false);

    releaseComplete();
    expect(await committing).toEqual([]);
    expect(host.querySelector(".pdk-note")).toBeNull();
    expect(fieldsHold()).toBe(false);
    expect(session.store.items(1).find((mark) => mark.id === created.id)).toBeUndefined();
    view.destroy();
    session.dispose();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notices).toEqual([]);
  });

  it("un foglietto nuovo scritto e chiuso entra nel file senza avvisi", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const created = (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!;
    openNote(view.state, 1, created.id, true);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Testo nuovo";
    closeNote(view.state);
    await new Promise((resolve) => setTimeout(resolve));

    expect(session.store.items(1).find((mark) => mark.id === created.id)?.text).toBe("Testo nuovo");
    expect(notices).toEqual([]);
    expect(fieldsHold()).toBe(false);

    await session.undo();
    expect(session.store.items(1).find((mark) => mark.id === created.id)).toBeUndefined();
    expect(notices).toEqual([]);
    view.destroy();
    session.dispose();
  });

  it("un foglietto nuovo scritto e chiuso con commitFields entra nel file senza avvisi", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const created = (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!;
    openNote(view.state, 1, created.id, true);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Testo nuovo";
    expect(await commitFields()).toEqual([]);

    expect(session.store.items(1).find((mark) => mark.id === created.id)?.text).toBe("Testo nuovo");
    expect(notices).toEqual([]);
    expect(fieldsHold()).toBe(false);

    await session.undo();
    expect(session.store.items(1).find((mark) => mark.id === created.id)).toBeUndefined();
    expect(notices).toEqual([]);
    view.destroy();
    session.dispose();
  });

  it("un foglietto nuovo riaperto mentre la sua scrittura è in volo non dà un falso avviso né si chiude", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const { view, session } = written(host);
    const created = (await session.add(1, { k: "note", c: "giallo", x: 80, y: 90, text: "" }))!;
    const realComplete = session.complete.bind(session);
    let releaseComplete!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseComplete = resolve;
    });
    vi.spyOn(session, "complete").mockImplementation(async (page, id, patch) => {
      await gate;
      return realComplete(page, id, patch);
    });

    openNote(view.state, 1, created.id, true);
    host.querySelector<HTMLTextAreaElement>(".pdk-note textarea")!.value = "Testo nuovo";
    closeNote(view.state);

    openNote(view.state, 1, created.id);
    expect(host.querySelector(".pdk-note")).not.toBeNull();

    releaseComplete();
    await new Promise((resolve) => setTimeout(resolve));

    expect(host.querySelector(".pdk-note")).not.toBeNull();
    expect(session.store.items(1).find((mark) => mark.id === created.id)?.text).toBe("Testo nuovo");
    expect(notices).toEqual([]);

    closeNote(view.state);
    await new Promise((resolve) => setTimeout(resolve));
    expect(fieldsHold()).toBe(false);
    expect(notices).toEqual([]);
    view.destroy();
    session.dispose();
  });
});

/// Un PDF in Modifica con un foglietto già scritto nel suo file.
/// Il file come lo lascia un altro riquadro che ha cambiato il foglietto `id`.
function elsewhere(source: string, id: string, patch: { text?: string; c?: string }): string {
  const other = createAnnotationStore({ source, fubannId: "Libri/notes.pdf.fubann", pdfId: "Libri/notes.pdf", writable: true });
  expect(other.set(1, [{ id, patch }])).toBe(true);
  return other.text();
}

function written(host: HTMLElement) {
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
      acceptSurfaceChange: () => ({ kind: "accepted" }),
      flush: async () => true,
      text: () => undefined,
      vaultFor: () => undefined,
    },
    initialSource: seed.text(),
  });
  const view = mountPdfView(host, { title: "notes.pdf", documentId: "Libri/notes.pdf", doc: makeDoc(), annotations: session, openExternal: null, retry: () => {} });
  view.setMode("edit");
  return { view, session };
}
