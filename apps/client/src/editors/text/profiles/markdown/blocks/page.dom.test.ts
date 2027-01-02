// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, undo } from "@codemirror/commands";
import { EditorState, Prec, StateEffect } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { liveReveal } from "../../../live-reveal";
import { propertyList, removeProperties, setProperty } from "../properties";
import { blocksMode, type BlocksOptions } from "./index";
import "../../../../../i18n/strings";
import { pageClassesWith, pageData, subpageLink } from "./page";
import { commitFields, fieldsHold } from "../../../../../state/open-fields";
import { renamedNotice } from "../page/header";
import { parsed, parsedView } from "../test-support";

// La testata della pagina in Blocchi (H12) e il suo menu «…» (H13).

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(doc: string, options: BlocksOptions = {}, readOnly = false): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        EditorState.readOnly.of(readOnly),
        blocksMode({ page: () => "Nota", ...options }),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  return view;
}

const title = (view: EditorView) => view.dom.querySelector<HTMLTextAreaElement>(".cm-fub-page-title")!;
const key = (target: HTMLElement, name: string) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("le proprietà che la testata scrive", () => {
  const state = (doc: string) => EditorState.create({ doc });
  const apply = (doc: string, key: string, value: string | readonly string[] | null) => {
    const before = state(doc);
    const change = setProperty(before, key, value);
    return change ? before.update({ changes: change }).state.doc.toString() : null;
  };

  it("togliere più voci insieme toglie il frontmatter che resterebbe vuoto, e solo quello", () => {
    const without = (doc: string, ...keys: string[]) => {
      const before = state(doc);
      return before.update({ changes: removeProperties(before, keys) }).state.doc.toString();
    };
    expect(without("---\ncover: x.png\ncover-y: 30\n---\nX", "cover", "cover-y")).toBe("X");
    expect(without("---\ncover-y: 30\n\ncover: x.png\n---\nX", "cover", "cover-y")).toBe("X");
    expect(without("---\ncover: x.png\ntags: a\ncover-y: 30\n---\nX", "cover", "cover-y")).toBe("---\ntags: a\n---\nX");
    expect(without("---\ncover: x.png\n# nota\ncover-y: 30\n---\nX", "cover", "cover-y")).toBe("---\n# nota\n---\nX");
    expect(without("---\ncover: x.png\n---\nX", "cover", "cover-y")).toBe("X");
    expect(without("X", "cover", "cover-y")).toBe("X");
  });

  it("una copertina nuova al posto della sola posizione rimasta tiene il frontmatter", () => {
    const before = state("---\ncover-y: 30\n---\nX");
    const changes = [setProperty(before, "cover", "x.png")!, ...removeProperties(before, ["cover-y"], true)];
    expect(before.update({ changes }).state.doc.toString()).toBe("---\ncover: x.png\n---\nX");
  });

  it("crea il frontmatter in cima quando non c'è", () => {
    expect(apply("Testo", "icon", "🌱")).toBe("---\nicon: 🌱\n---\nTesto");
  });

  it("sostituisce la voce che c'era, con tutte le sue righe, e tiene la forma dell'elenco", () => {
    expect(apply("---\ncssclasses:\n  - wide\n  - serif\ntags: a\n---\nX", "cssclasses", ["wide"]))
      .toBe("---\ncssclasses:\n  - wide\ntags: a\n---\nX");
    expect(apply("---\ncssclasses: [wide, serif]\n---\nX", "cssclasses", ["wide"]))
      .toBe("---\ncssclasses: [wide]\n---\nX");
    // Senza voci un elenco a righe non sa più dire d'essere un elenco: `[]`.
    expect(apply("---\ncssclasses:\n- wide\n---\nX", "cssclasses", []))
      .toBe("---\ncssclasses: []\n---\nX");
  });

  it("aggiunge la voce prima della riga di chiusura, e la toglie con null", () => {
    expect(apply("---\ntags: a\n---\nX", "cover", "img/mare.png")).toBe("---\ntags: a\ncover: img/mare.png\n---\nX");
    expect(apply("---\ntags: a\ncover: x.png\n---\nX", "cover", null)).toBe("---\ntags: a\n---\nX");
    expect(apply("Testo", "cover", null)).toBeNull();
  });

  it("mette fra virgolette ciò che YAML leggerebbe come altro", () => {
    expect(apply("X", "cover", "#rosso")).toBe("---\ncover: \"#rosso\"\n---\nX");
    expect(apply("X", "icon", "true")).toBe("---\nicon: \"true\"\n---\nX");
  });

  it("legge una classe a elenco in ogni forma", () => {
    expect(propertyList(state("---\ncssclasses: [wide, mono]\n---\n"), "cssclasses")).toEqual(["wide", "mono"]);
    expect(propertyList(state("---\ncssclasses:\n  - small\n---\n"), "cssclasses")).toEqual(["small"]);
    expect(propertyList(state("---\ncssclasses: wide\n---\n"), "cssclasses")).toEqual(["wide"]);
    expect(propertyList(state("Testo"), "cssclasses")).toEqual([]);
  });
});

describe("le classi del menu «…»", () => {
  it("accende e spegne larghezza e testo piccolo, lasciando le altre", () => {
    expect(pageClassesWith(["mia"], { toggle: "wide" })).toEqual(["mia", "wide"]);
    expect(pageClassesWith(["wide", "mia"], { toggle: "wide" })).toEqual(["mia"]);
  });

  it("tiene un carattere solo, o quello del tema", () => {
    expect(pageClassesWith(["serif", "wide"], { font: "mono" })).toEqual(["wide", "mono"]);
    expect(pageClassesWith(["sans", "mia"], { font: null })).toEqual(["mia"]);
  });
});

describe("la testata della pagina", () => {
  it("mostra il nome del file come titolo, prima del testo", () => {
    const view = mount("# Uno\n\nTesto");
    const header = view.dom.querySelector(".cm-fub-page")!;
    expect(header).not.toBeNull();
    expect(header.compareDocumentPosition(view.dom.querySelector(".cm-line")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title(view).value).toBe("Nota");
    // Senza chi rinomina, il titolo non si cambia.
    expect(title(view).readOnly).toBe(true);
  });

  it("legge icona, copertina e classi dal frontmatter", () => {
    const view = mount("---\nicon: 🌱\ncover: mare.png\ncssclasses: [wide, mono]\n---\nTesto", { folderPage: () => true });
    expect(pageData(view.state)).toMatchObject({ title: "Nota", folder: true, icon: "🌱", cover: "mare.png", classes: ["wide", "mono"] });
    expect(view.dom.querySelector(".cm-fub-page-icon")?.textContent).toBe("🌱");
    expect(title(view).title).toContain("cartella");
  });

  it("Invio rinomina col titolo scritto e porta al testo", async () => {
    const rename = vi.fn(async () => null);
    const view = mount("---\ntags: a\n---\nTesto", { rename });
    const field = title(view);
    expect(field.readOnly).toBe(false);
    field.focus();
    field.value = "Nota nuova";
    key(field, "Enter");
    await settle();
    expect(rename).toHaveBeenCalledTimes(1);
    expect(rename).toHaveBeenCalledWith("Nota nuova");
    // Il cursore va sulla prima riga dopo il frontmatter.
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("Testo");
  });

  it("un nome rifiutato torna indietro e dice perché", async () => {
    const notify = vi.fn();
    const rename = vi.fn(async () => "C'è già una nota con quel nome");
    const view = mount("Testo", { rename, notify });
    const field = title(view);
    field.value = "Altra";
    key(field, "Enter");
    await settle();
    expect(field.value).toBe("Nota");
    expect(notify).toHaveBeenCalledWith("C'è già una nota con quel nome", "guasto");
  });

  it("Esc lascia il nome di prima, e un titolo vuoto non rinomina", async () => {
    const rename = vi.fn(async () => null);
    const view = mount("Testo", { rename });
    const field = title(view);
    field.value = "Altro";
    key(field, "Escape");
    expect(field.value).toBe("Nota");
    field.value = "   ";
    field.dispatchEvent(new FocusEvent("blur"));
    await settle();
    expect(rename).not.toHaveBeenCalled();
  });

  it("Ctrl+Z nel titolo senza modifiche sue annulla la nota, un passo per tasto (IMP-6105)", () => {
    const view = mount("Testo", { rename: async () => null });
    const at = view.state.doc.length;
    view.dispatch({ changes: { from: at, insert: "\n\nUno" }, userEvent: "input" });
    view.dispatch({ changes: { from: view.state.doc.length, insert: "\n\nDue" }, userEvent: "input" });
    const field = title(view);
    field.focus();
    const chord = (name: string, shiftKey = false) => {
      const event = new KeyboardEvent("keydown", { key: name, ctrlKey: true, shiftKey, bubbles: true, cancelable: true });
      field.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(chord("z")).toBe(true);
    expect(view.state.doc.toString()).toBe("Testo\n\nUno");
    expect(chord("z")).toBe(true);
    expect(view.state.doc.toString()).toBe("Testo");
    expect(chord("Z", true)).toBe(true);
    expect(view.state.doc.toString()).toBe("Testo\n\nUno");
    expect(chord("y")).toBe(true);
    expect(view.state.doc.toString()).toBe("Testo\n\nUno\n\nDue");
    // Con un nome scritto nel titolo, Ctrl+Z è del campo: la nota non cambia.
    field.value = "Altro";
    expect(chord("z")).toBe(false);
    expect(view.state.doc.toString()).toBe("Testo\n\nUno\n\nDue");
  });

  it("↑ sulla prima riga porta al titolo", () => {
    const view = mount("Testo\n\nAltro", { rename: async () => null });
    view.focus();
    const handled = runScopeHandlers(view, new KeyboardEvent("keydown", { key: "ArrowUp" }), "editor");
    expect(handled).toBe(true);
    expect(document.activeElement).toBe(title(view));
  });

  it("il menu «…» scrive cssclasses con un passo d'annullamento", () => {
    const view = mount("---\ncssclasses: [mia]\n---\nTesto");
    view.dom.querySelector<HTMLButtonElement>(".cm-fub-page-more")!.click();
    const wide = [...document.querySelectorAll<HTMLElement>("[role=menuitemcheckbox]")].find((item) => item.textContent?.endsWith("Larghezza piena"))!;
    expect(wide.getAttribute("aria-checked")).toBe("false");
    wide.click();
    expect(view.state.doc.toString()).toBe("---\ncssclasses: [mia, wide]\n---\nTesto");
    view.dom.querySelector<HTMLButtonElement>(".cm-fub-page-more")!.click();
    const mono = [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")].find((item) => item.textContent?.endsWith("Monospaziato"))!;
    mono.click();
    expect(propertyList(view.state, "cssclasses")).toEqual(["mia", "wide", "mono"]);
    undo(view);
    expect(propertyList(view.state, "cssclasses")).toEqual(["mia", "wide"]);
  });

  it("una figura del set si disegna, si sceglie e si scrive `icon: fub:<nome>` (Scrittoio 2)", () => {
    const view = mount("---\nicon: fub:book\n---\nTesto");
    const icon = view.dom.querySelector<HTMLButtonElement>(".cm-fub-page-icon")!;
    expect(icon.querySelector("svg")?.getAttribute("data-icon")).toBe("book");
    expect(icon.textContent).toBe("");
    expect(icon.getAttribute("aria-label")).toContain("Libro");
    icon.click();
    const figure = document.querySelector<HTMLButtonElement>('.cm-fub-page-popover [data-icon="fub:heart"]')!;
    expect(figure.querySelector("svg")).not.toBeNull();
    figure.click();
    expect(view.state.doc.toString()).toBe("---\nicon: fub:heart\n---\nTesto");
  });

  it("il pannello dell'icona: schede Figure ed Emoji, ricerca che filtra la scheda, scelta con avviso e fuoco sull'icona", async () => {
    const notify = vi.fn();
    const view = mount("---\nicon: fub:book\n---\nTesto", { notify });
    view.dom.querySelector<HTMLButtonElement>(".cm-fub-page-icon")!.click();
    const panel = document.querySelector<HTMLElement>(".cm-fub-icon-popover")!;
    const tabs = [...panel.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Figure", "Emoji"]);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    expect(panel.querySelector(".cm-fub-icon-remove")?.textContent).toBe("Togli");
    const input = panel.querySelector<HTMLInputElement>(".cm-fub-icon-search input")!;
    expect(document.activeElement).toBe(input);
    expect(input.placeholder).toBe("Cerca per nome, in italiano o in inglese");
    // L'icona di adesso è segnata.
    expect(panel.querySelector('[data-icon="fub:book"]')?.getAttribute("aria-pressed")).toBe("true");
    // La ricerca filtra le figure…
    input.value = "cuore";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect([...panel.querySelectorAll<HTMLElement>(".cm-fub-icon-grid > button")].map((b) => b.dataset.icon)).toEqual(["fub:heart"]);
    // …e, sulla scheda Emoji, le emoji.
    tabs[1]!.click();
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
    const shown = () => [...panel.querySelectorAll<HTMLElement>(".cm-fub-icon-grid > button")].map((b) => b.dataset.icon);
    await vi.waitFor(() => expect(shown()).toContain("❤️"));
    expect(shown().every((icon) => !icon?.startsWith("fub:"))).toBe(true);
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.waitFor(() => expect(shown()).toHaveLength(32));
    panel.querySelector<HTMLButtonElement>('.cm-fub-icon-grid [data-icon="🌱"]')!.click();
    expect(view.state.doc.toString()).toBe("---\nicon: 🌱\n---\nTesto");
    expect(document.querySelector(".cm-fub-icon-popover")).toBeNull();
    expect(notify).toHaveBeenCalledWith(["Scritto: ", { code: "icon: 🌱" }, ". Si vede anche nel cassetto, nella linguetta e davanti ai link."], "info");
    expect(document.activeElement).toBe(view.dom.querySelector(".cm-fub-page-icon"));
  });

  it("«Togli» leva anche un'icona che la testata non sa mostrare", () => {
    const view = mount("---\nicon: cartella/foto.png\ntags: a\n---\nTesto");
    [...view.dom.querySelectorAll<HTMLButtonElement>(".cm-fub-page-tool")].find((button) => button.textContent === "Aggiungi un'icona")!.click();
    document.querySelector<HTMLButtonElement>(".cm-fub-icon-popover .cm-fub-icon-remove")!.click();
    expect(view.state.doc.toString()).toBe("---\ntags: a\n---\nTesto");
  });

  it("una figura scelta dice che segue il tema; «Togli» toglie `icon:` dal frontmatter", () => {
    const notify = vi.fn();
    const view = mount("---\nicon: 🌱\ntags: a\n---\nTesto", { notify });
    view.dom.querySelector<HTMLButtonElement>(".cm-fub-page-icon")!.click();
    document.querySelector<HTMLButtonElement>('.cm-fub-icon-popover [data-icon="fub:heart"]')!.click();
    expect(view.state.doc.toString()).toBe("---\nicon: fub:heart\ntags: a\n---\nTesto");
    expect(notify).toHaveBeenLastCalledWith(["Scritto: ", { code: "icon: fub:heart" }, ". Le figure seguono il colore del tema."], "info");
    view.dom.querySelector<HTMLButtonElement>(".cm-fub-page-icon")!.click();
    document.querySelector<HTMLButtonElement>(".cm-fub-icon-popover .cm-fub-icon-remove")!.click();
    expect(view.state.doc.toString()).toBe("---\ntags: a\n---\nTesto");
    expect(notify).toHaveBeenLastCalledWith("Tolta l'icona: «icon:» esce dal frontmatter.", "info");
    expect(view.dom.querySelector(".cm-fub-page-icon")).toBeNull();
    // Senza icona il fuoco va su «Aggiungi un'icona».
    expect(document.activeElement).toBe(view.dom.querySelector('.cm-fub-page-tool[data-tool="icon"]'));
    // In una nota senza icona «Togli» c'è e risponde, come nel prototipo, ma
    // non scrive niente e dice perché.
    view.dom.querySelector<HTMLButtonElement>('.cm-fub-page-tool[data-tool="icon"]')!.click();
    const remove = document.querySelector<HTMLButtonElement>(".cm-fub-icon-popover .cm-fub-icon-remove")!;
    expect(remove.disabled).toBe(false);
    remove.click();
    expect(view.state.doc.toString()).toBe("---\ntags: a\n---\nTesto");
    expect(document.querySelector(".cm-fub-icon-popover")).toBeNull();
    expect(notify).toHaveBeenLastCalledWith("La nota non ha un'icona sua: non c'è niente da togliere.", "info");
    expect(document.activeElement).toBe(view.dom.querySelector('.cm-fub-page-tool[data-tool="icon"]'));
  });

  it("Invio nel titolo rinomina e l'avviso dice il nome nuovo", async () => {
    const notify = vi.fn();
    const view = mount("Testo", { rename: vi.fn(async () => null), notify });
    const field = title(view);
    field.value = "Diario";
    key(field, "Enter");
    await settle();
    expect(notify).toHaveBeenCalledWith("Rinominata in «Diario.md».", "info");
  });

  it("l'estensione scritta nel titolo non si dice doppia, e il nome di prima non è una rinomina", async () => {
    const notify = vi.fn();
    const view = mount("Testo", { rename: vi.fn(async () => null), renamedPage: (name) => name.replace(/\.md$/, ""), notify });
    title(view).value = "Nota.md";
    key(title(view), "Enter");
    await settle();
    expect(title(view).value).toBe("Nota");
    expect(notify).not.toHaveBeenCalled();
    title(view).value = "Diario.md";
    key(title(view), "Enter");
    await settle();
    expect(notify).toHaveBeenCalledWith("Rinominata in «Diario.md».", "info");
  });

  it("l'avviso della rinomina dice quanti link ha aggiornato, e niente con zero", async () => {
    const cases: [number, string][] = [
      [0, "Rinominata in «Diario.md»."],
      [1, "Rinominata in «Diario.md», con il link che la nomina."],
      [4, "Rinominata in «Diario.md», con i 4 link che la nominano."],
    ];
    for (const [links, notice] of cases) {
      const notify = vi.fn();
      const view = mount("Testo", { rename: vi.fn(async () => ({ links })), notify });
      const field = title(view);
      field.value = "Diario";
      key(field, "Enter");
      await settle();
      expect(notify).toHaveBeenCalledWith(notice, "info");
    }
  });

  it("una rinomina fallita non dice un conto: dice il perché no", async () => {
    const notify = vi.fn();
    const view = mount("Testo", { rename: vi.fn(async () => "Il nome c'è già."), notify });
    const field = title(view);
    field.value = "Diario";
    key(field, "Enter");
    await settle();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith("Il nome c'è già.", "guasto");
    expect(field.value).toBe("Nota");
  });

  it("in inglese l'avviso ha i suoi plurali", () => {
    vi.stubGlobal("navigator", { language: "en" });
    try {
      expect(renamedNotice("Diary.md", 0)).toBe("Renamed to «Diary.md».");
      expect(renamedNotice("Diary.md", 1)).toBe("Renamed to «Diary.md», along with the link that points to it.");
      expect(renamedNotice("Diary.md", 4)).toBe("Renamed to «Diary.md», along with the 4 links that point to it.");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("un `fub:` sconosciuto o un indirizzo non si mostrano, e si può scegliere un'icona", () => {
    for (const value of ["fub:astronave", "https://notion.so/icon.png"]) {
      const view = mount(`---\nicon: ${value}\n---\nTesto`);
      expect(view.dom.querySelector(".cm-fub-page-icon")).toBeNull();
      const tools = [...view.dom.querySelectorAll<HTMLButtonElement>(".cm-fub-page-tool")].map((button) => button.textContent);
      expect(tools).toContain("Aggiungi un'icona");
    }
  });

  it("la copertina si scrive dal suo riquadro e si toglie", () => {
    const view = mount("Testo");
    const add = [...view.dom.querySelectorAll<HTMLButtonElement>(".cm-fub-page-tool")].find((button) => button.textContent === "Aggiungi una copertina")!;
    add.click();
    const field = document.querySelector<HTMLInputElement>(".cm-fub-page-popover input")!;
    field.value = "img/mare.png";
    key(field, "Enter");
    expect(view.state.doc.toString()).toBe("---\ncover: img/mare.png\n---\nTesto");
  });

  it("togliere la copertina spostata non lascia due `---` vuote, e un Annulla la rimette", () => {
    const doc = "---\ncover: img/mare.png\ncover-y: 30\n---\nTesto";
    const view = mount(doc, { mountImage: () => () => {} });
    [...view.dom.querySelectorAll<HTMLButtonElement>(".cm-fub-page-cover-tool")].find((button) => button.textContent === "Cambia copertina")!.click();
    [...document.querySelectorAll<HTMLButtonElement>(".cm-fub-page-popover button")].find((button) => button.textContent === "Togli la copertina")!.click();
    expect(view.state.doc.toString()).toBe("Testo");
    undo(view);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("in sola lettura non offre strumenti", () => {
    const view = mount("---\nicon: 🌱\n---\nTesto", { rename: async () => null }, true);
    expect(view.dom.querySelector(".cm-fub-page-tools")).toBeNull();
    expect(title(view).readOnly).toBe(true);
    expect(view.dom.querySelector<HTMLButtonElement>(".cm-fub-page-icon")!.disabled).toBe(true);
  });

  it("«Nuova sottopagina» dice che cosa succede, crea e scrive il link", async () => {
    const subpage = vi.fn(async () => null);
    const view = mount("Testo\n\nAltro", { subpage });
    view.dispatch({ selection: { anchor: 2 } });
    [...view.dom.querySelectorAll<HTMLButtonElement>(".cm-fub-page-tool")].find((button) => button.textContent === "Nuova sottopagina")!.click();
    expect(document.querySelector(".cm-fub-page-popover .cm-fub-page-note")?.textContent).toContain("diventa la pagina della cartella «Nota»");
    const field = document.querySelector<HTMLInputElement>(".cm-fub-page-popover input")!;
    expect(fieldsHold()).toBe(false);
    field.value = "Tappe";
    // Chi chiude Fub adesso non la crea e non la butta: si ferma.
    expect(await commitFields()).toEqual([{ doc: "La sottopagina", reason: expect.stringContaining("non è ancora confermato") }]);
    expect(subpage).not.toHaveBeenCalled();
    key(field, "Enter");
    await settle();
    expect(fieldsHold()).toBe(false);
    expect(subpage).toHaveBeenCalledWith("Tappe");
    expect(view.state.doc.toString()).toBe("Testo\n\n[[Tappe]]\n\nAltro");
  });

  it("una sottopagina rifiutata non scrive niente e dice perché", async () => {
    const notify = vi.fn();
    const view = mount("Testo", { subpage: async () => "C'è già", notify, folderPage: () => true });
    [...view.dom.querySelectorAll<HTMLButtonElement>(".cm-fub-page-tool")].find((button) => button.textContent === "Nuova sottopagina")!.click();
    expect(document.querySelector(".cm-fub-page-popover .cm-fub-page-note")?.textContent).toContain("nasce nella cartella");
    const field = document.querySelector<HTMLInputElement>(".cm-fub-page-popover input")!;
    field.value = "Tappe";
    key(field, "Enter");
    await settle();
    expect(view.state.doc.toString()).toBe("Testo");
    expect(notify).toHaveBeenCalledWith("C'è già", "guasto");
  });

  it("se la nota diventa di sola lettura mentre la sottopagina nasce, dice che manca il link", async () => {
    const notify = vi.fn();
    const readOnly = StateEffect.appendConfig.of(Prec.highest(EditorState.readOnly.of(true)));
    const view: EditorView = mount("Testo", { subpage: async () => { view.dispatch({ effects: readOnly }); return null; }, notify, folderPage: () => true });
    [...view.dom.querySelectorAll<HTMLButtonElement>(".cm-fub-page-tool")].find((button) => button.textContent === "Nuova sottopagina")!.click();
    const field = document.querySelector<HTMLInputElement>(".cm-fub-page-popover input")!;
    field.value = "Tappe";
    key(field, "Enter");
    await settle();
    expect(view.state.doc.toString()).toBe("Testo");
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("La sottopagina «Tappe» c'è"), "guasto");
  });

  it("una sottopagina che l'host rifiuta con un errore tipizzato dice che cosa e la specie, mai «[object Object]»", async () => {
    const notify = vi.fn();
    const refused = { kind: "already_exists", message: "Tappe.md esiste già nel vault" };
    const view = mount("Testo", { subpage: async () => { throw refused; }, notify, folderPage: () => true });
    [...view.dom.querySelectorAll<HTMLButtonElement>(".cm-fub-page-tool")].find((button) => button.textContent === "Nuova sottopagina")!.click();
    const field = document.querySelector<HTMLInputElement>(".cm-fub-page-popover input")!;
    field.value = "Tappe";
    key(field, "Enter");
    await settle();
    expect(view.state.doc.toString()).toBe("Testo");
    expect(notify).toHaveBeenCalledWith("Non ho potuto creare la sottopagina «Tappe»: esiste già qualcosa con lo stesso nome", "guasto");
  });
});

describe("dove va il link della sottopagina", () => {
  const at = (doc: string, head: number) => {
    const state = parsed(EditorState.create({ doc, selection: { anchor: head }, extensions: [markdown({ base: markdownGrammar })] }));
    const place = subpageLink(state, "Tappe");
    return state.update({ changes: { from: place.from, insert: place.insert } }).state.doc.toString();
  };

  it("in una riga vuota, o in un paragrafo dopo il blocco del cursore", () => {
    expect(at("Uno\n\nDue", 4)).toBe("Uno\n\n[[Tappe]]\n\nDue");
    expect(at("Uno\nancora\n\nDue", 1)).toBe("Uno\nancora\n\n[[Tappe]]\n\nDue");
  });

  it("mai dentro un blocco che ha righe vuote, né in mezzo a un elenco", () => {
    expect(at("```\nuno\n\ndue\n```\n\nDopo", 8)).toBe("```\nuno\n\ndue\n```\n\n[[Tappe]]\n\nDopo");
    expect(at("```\nuno\n\ndue\n```", 5)).toBe("```\nuno\n\ndue\n```\n\n[[Tappe]]");
    expect(at("```\nuno\n\ndue", 5)).toBe("```\nuno\n\ndue\n```\n\n[[Tappe]]");
    expect(at("- a\n- b\n\nDopo", 1)).toBe("- a\n- b\n\n[[Tappe]]\n\nDopo");
    expect(at("# Uno\nTesto", 3)).toBe("# Uno\n\n[[Tappe]]\n\nTesto");
  });

  it("in una riga già staccata non aggiunge altro vuoto", () => {
    expect(at("Uno\n\n\n\nDue", 5)).toBe("Uno\n\n[[Tappe]]\n\nDue");
    expect(at("", 0)).toBe("[[Tappe]]");
  });

  it("mai dentro il frontmatter", () => {
    expect(at("---\ntags: a\n---\nTesto", 5)).toBe("---\ntags: a\n---\nTesto\n\n[[Tappe]]");
  });
});

describe("la copertina fra un disegno della testata e l'altro", () => {
  function counted() {
    const mounted: { html: string; img: HTMLImageElement; dispose: ReturnType<typeof vi.fn> }[] = [];
    const mountImage = (target: HTMLElement, html: string) => {
      const img = document.createElement("img");
      target.append(img);
      const dispose = vi.fn(() => img.remove());
      mounted.push({ html, img, dispose });
      return dispose;
    };
    return { mounted, mountImage };
  }
  const coverImg = (view: EditorView) => view.dom.querySelector<HTMLImageElement>(".cm-fub-page-cover img");
  const write = (view: EditorView, key: string, value: string) => {
    view.dispatch({ changes: setProperty(view.state, key, value)! });
  };

  it("un'altra proprietà rifà la testata ma non l'immagine: niente lampo sul fondo", async () => {
    const { mounted, mountImage } = counted();
    const view = mount("---\nicon: 🌱\ncover: mare.png\n---\nTesto", { mountImage });
    expect(mounted).toHaveLength(1);
    const first = coverImg(view);
    write(view, "icon", "🌊");
    await settle();
    expect(view.dom.querySelector(".cm-fub-page-icon")?.textContent).toContain("🌊");
    expect(mounted, "l'immagine non si rimonta").toHaveLength(1);
    expect(coverImg(view)).toBe(first);
    expect(mounted[0]!.dispose).not.toHaveBeenCalled();
  });

  it("una sorgente nuova monta l'immagine nuova e smonta la vecchia; chiusa la nota, si smonta anche quella", async () => {
    const { mounted, mountImage } = counted();
    const view = mount("---\ncover: mare.png\n---\nTesto", { mountImage });
    write(view, "cover", "monti.png");
    await settle();
    expect(mounted).toHaveLength(2);
    expect(mounted[0]!.dispose).toHaveBeenCalledTimes(1);
    expect(coverImg(view)).toBe(mounted[1]!.img);
    view.destroy();
    views.splice(views.indexOf(view), 1);
    await settle();
    expect(mounted[1]!.dispose).toHaveBeenCalledTimes(1);
  });
});

describe("Mod-a e la testata", () => {
  it.each([["# Nota\n\nUno\n\nDue"], ["---\nstato: aperto\n---\n# Nota\n\nUno\n\nDue"]])("%j: tutti i blocchi sono quelli del corpo, senza il titolo ripiegato", (doc) => {
    const view = mount(doc);
    view.dispatch({ selection: { anchor: doc.length } });
    for (let i = 0; i < 2; i++) runScopeHandlers(view, new KeyboardEvent("keydown", { key: "a", ctrlKey: true, keyCode: 65 }), "editor");
    const { from, to } = view.state.selection.main;
    expect(view.state.sliceDoc(from, to)).toBe("Uno\n\nDue");
  });
});
