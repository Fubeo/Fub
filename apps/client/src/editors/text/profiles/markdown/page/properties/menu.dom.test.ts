// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, undo } from "@codemirror/commands";
import { EditorState, Prec, StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "../../grammar";
import { livePreview } from "../../livepreview";
import { liveReveal } from "../../../../live-reveal";
import { propertiesDisplay } from "../../../../properties-display";
import { blocksMode } from "../../blocks/index";
import type { BlocksOptions } from "../../blocks/handles";
import { loadLazyParts } from "../../../../../../ui/lazy-part";
import { plainText } from "../../../../../../ui/notify";
import { parsedView } from "../../test-support";
import { parsePropertyTypes } from "./kind";
import { commitFields, fieldsHold } from "../../../../../../state/open-fields";

// I pezzi che arrivano con un `import()` (`ui/lazy-part.ts`) qui ci sono già,
// come dopo il riscaldamento: i gesti si guardano col loro codice.
beforeAll(loadLazyParts);

// Il menu di una proprietà (T8), dal suo nome: Rinomina, Tipo, In evidenza,
// Togli dalla nota. Da tastiera e col puntatore.

// Gli avvisi con «Annulla» (`undo-offer.ts`) passano dalla porta della shell.
const toasts = vi.hoisted(() => ({ calls: [] as { message: string; action?: { label: string; run: () => void } }[] }));
vi.mock("../../../../../../ui/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../../../ui/notify")>()),
  notify: (message: string, _tone: string, action?: { label: string; run: () => void }) => toasts.calls.push({ message, action }),
}));

const views: EditorView[] = [];
beforeEach(() => vi.stubGlobal("navigator", { language: "it" }));
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function mount(doc: string, options: Partial<BlocksOptions> = {}): { view: EditorView; notices: string[] } {
  const notices: string[] = [];
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        propertiesDisplay.of("visible"),
        blocksMode({ page: () => "Nota", notify: (message) => notices.push(plainText(message)), ...options }),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  return { view, notices };
}

const text = (view: EditorView) => view.state.doc.toString();
const keyButton = (view: EditorView, key: string) => view.dom.querySelector<HTMLElement>(`.cm-fub-page-prop[data-key="${key}"] .cm-fub-page-prop-key`)!;
const menu = () => document.querySelector<HTMLElement>(".cm-fub-prop-menu")!;
const item = (label: string) => [...menu().querySelectorAll<HTMLElement>("[role^=menuitem]")].find((row) => row.textContent?.includes(label))!;
const press = (target: Element, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
const shown = (view: EditorView) => [...view.dom.querySelectorAll<HTMLElement>(".cm-fub-page-prop")].map((row) => row.dataset.key);

const NOTE = "---\nstato: aperto\nluogo: Torino\nfatto: true\nanno: 2026\nfonte: archivio\n---\nTesto";

describe("il menu della proprietà", () => {
  it("dice nome e tipo, e si apre dal nome", () => {
    const { view } = mount(NOTE);
    const key = keyButton(view, "anno");
    expect(key.getAttribute("aria-haspopup")).toBe("menu");
    key.click();
    expect(menu().textContent).toContain("anno · Numero");
    expect(key.getAttribute("aria-expanded")).toBe("true");
  });

  it("Rinomina, da tastiera: ↓ fino alla voce, Invio, il nome nuovo, Invio; un nome già preso lo dice", () => {
    const { view } = mount(NOTE);
    keyButton(view, "luogo").click();
    const rename = item("Rinomina");
    rename.focus();
    press(rename, "Enter");
    const field = document.querySelector<HTMLInputElement>(".cm-fub-prop-rename input")!;
    expect(field.value).toBe("luogo");
    field.value = "stato";
    press(field, "Enter");
    expect(document.querySelector(".cm-fub-prop-rename .cm-fub-prop-note")!.textContent).toContain("C'è già una proprietà «stato»");
    expect(text(view)).toBe(NOTE);
    field.value = "città";
    press(field, "Enter");
    expect(text(view)).toBe(NOTE.replace("luogo: Torino", "città: Torino"));
    undo(view);
    expect(text(view)).toBe(NOTE);
  });

  it("Rinomina dice perché non scrive: il nome vuoto, e la nota diventata in sola lettura", () => {
    const { view } = mount(NOTE);
    keyButton(view, "luogo").click();
    press(item("Rinomina"), "Enter");
    const field = document.querySelector<HTMLInputElement>(".cm-fub-prop-rename input")!;
    const said = () => document.querySelector(".cm-fub-prop-rename .cm-fub-prop-note")!.textContent;
    field.value = "  ";
    press(field, "Enter");
    expect(said()).toContain("Scrivi un nome");
    view.dispatch({ effects: StateEffect.appendConfig.of(Prec.highest(EditorState.readOnly.of(true))) });
    field.value = "città";
    press(field, "Enter");
    expect(said()).toContain("sola lettura");
    expect(field.value).toBe("città");
    expect(text(view)).toBe(NOTE);
  });

  it("Rinomina resta aperta se la nota è cambiata altrove mentre il menu era aperto; chiusa, la testata si aggiorna", () => {
    const { view } = mount(NOTE);
    keyButton(view, "luogo").click();
    const from = NOTE.indexOf("aperto");
    view.dispatch({ changes: { from, to: from + 6, insert: "chiuso" } });
    press(item("Rinomina"), "Enter");
    const field = document.querySelector<HTMLInputElement>(".cm-fub-prop-rename input")!;
    expect(field.isConnected).toBe(true);
    expect(keyButton(view, "luogo").isConnected).toBe(true);
    field.value = "città";
    press(field, "Enter");
    expect(document.querySelector(".cm-fub-prop-rename")).toBeNull();
    expect(text(view)).toBe(NOTE.replace("aperto", "chiuso").replace("luogo: Torino", "città: Torino"));
    expect(shown(view)).toContain("città");
    expect(view.dom.querySelector(".cm-fub-page-prop[data-key=stato]")!.textContent).toContain("chiuso");
  });

  it("il nome nuovo a metà ferma chi chiude Fub; Esc lo lascia", async () => {
    const { view } = mount(NOTE);
    keyButton(view, "luogo").click();
    press(item("Rinomina"), "Enter");
    const field = document.querySelector<HTMLInputElement>(".cm-fub-prop-rename input")!;
    expect(fieldsHold()).toBe(false);
    field.value = "città";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    expect(await commitFields()).toHaveLength(1);
    expect(document.activeElement).toBe(field);
    press(field, "Escape");
    expect(fieldsHold()).toBe(false);
    expect(text(view)).toBe(NOTE);
  });

  it("Tipo dichiara il tipo nel registro del vault, e lo dice", async () => {
    const declared: [string, string][] = [];
    const { view, notices } = mount(NOTE, {
      setPropertyType: async (key, type) => {
        declared.push([key, type]);
        return null;
      },
    });
    keyButton(view, "luogo").click();
    item("Tipo").click();
    expect(menu().querySelector("[role=menuitemradio][aria-checked=true]")).toBeNull();
    item("Data e ora").click();
    await Promise.resolve();
    await Promise.resolve();
    expect(declared).toEqual([["luogo", "date_time"]]);
    expect(notices[notices.length - 1]).toContain("in tutto il vault");
    expect(text(view)).toBe(NOTE);
  });

  it("Tipo offre Persone, con la sua figura, subito prima della Relazione; dichiarata, è spuntata", async () => {
    const declared: [string, string][] = [];
    const types = parsePropertyTypes(JSON.stringify({ version: 1, types: { persone: "people" } }));
    const { view } = mount("---\npersone: \"[[Persone/Anna Bianchi]]\"\nluogo: Torino\n---\nTesto", {
      propertyTypes: () => types,
      setPropertyType: async (key, type) => {
        declared.push([key, type]);
        return null;
      },
    });
    keyButton(view, "persone").click();
    item("Tipo").click();
    const radios = () => [...menu().querySelectorAll<HTMLElement>("[role=menuitemradio]")].map((row) => row.textContent?.trim());
    expect(radios()).toEqual(["Testo", "Numero", "Selezione", "Stato", "Casella", "Data", "Data e ora", "Elenco", "Etichette", "Persone✓", "Relazione", "URL"]);
    const checked = menu().querySelector<HTMLElement>("[role=menuitemradio][aria-checked=true]")!;
    expect(checked.textContent?.trim()).toBe("Persone✓");
    expect(checked.querySelector("use, svg")).not.toBeNull();
    press(document.activeElement!, "Escape");
    expect(menu()).toBeNull();
    keyButton(view, "luogo").click();
    item("Tipo").click();
    item("Persone").click();
    await Promise.resolve();
    await Promise.resolve();
    expect(declared).toEqual([["luogo", "people"]]);
  });

  it("da tastiera il fuoco resta nel menu: Invio e → aprono «Tipo», ← e Backspace tornano su «Tipo»", () => {
    const { view } = mount(NOTE, { setPropertyType: async () => null });
    keyButton(view, "luogo").click();
    const type = item("Tipo");
    type.focus();
    press(type, "Enter");
    const back = item("Tipo di «luogo»");
    expect(back).toBeDefined();
    expect(menu().contains(document.activeElement)).toBe(true);
    press(document.activeElement!, "ArrowLeft");
    expect(item("Tipo di «luogo»")).toBeUndefined();
    expect(document.activeElement).toBe(item("Tipo"));
    press(document.activeElement!, "ArrowRight");
    expect(item("Tipo di «luogo»")).toBeDefined();
    expect(menu().contains(document.activeElement)).toBe(true);
    press(document.activeElement!, "Backspace");
    expect(document.activeElement).toBe(item("Tipo"));
    // → su un'altra voce non apre niente.
    item("Rinomina").focus();
    press(document.activeElement!, "ArrowRight");
    expect(item("Tipo di «luogo»")).toBeUndefined();
  });

  it("un registro che rifiuta con un errore tipizzato lo dice con la specie, mai «[object Object]»", async () => {
    const { view, notices } = mount(NOTE, {
      setPropertyType: async () => {
        throw { kind: "internal", message: "parse failed: yaml codec" };
      },
    });
    keyButton(view, "luogo").click();
    item("Tipo").click();
    item("Data e ora").click();
    await vi.waitFor(() => expect(notices.length).toBeGreaterThan(0));
    const said = notices[notices.length - 1]!;
    expect(said).toContain("luogo");
    expect(said).toContain("si è verificato un problema imprevisto");
    expect(said).not.toContain("[object");
    expect(said).not.toContain("parse failed");
  });

  it("senza chi scrive il registro, «Tipo» non c'è", () => {
    const { view } = mount(NOTE);
    keyButton(view, "luogo").click();
    expect(item("Tipo")).toBeUndefined();
  });

  it("Metti in evidenza: la voce va fra le prime quattro; Togli dall'evidenza: in fondo", () => {
    const { view } = mount(NOTE);
    expect(shown(view)).toEqual(["stato", "luogo", "fatto", "anno"]);
    // «fonte» sta fra le altre: «Altre 1 proprietà» la mostra.
    view.dom.querySelector<HTMLElement>(".cm-fub-page-props-more")!.click();
    keyButton(view, "fonte").click();
    item("Metti in evidenza").click();
    expect(text(view)).toBe("---\nstato: aperto\nluogo: Torino\nfatto: true\nfonte: archivio\nanno: 2026\n---\nTesto");
    keyButton(view, "stato").click();
    item("Togli dall'evidenza").click();
    expect(text(view)).toBe("---\nluogo: Torino\nfatto: true\nfonte: archivio\nanno: 2026\nstato: aperto\n---\nTesto");
    undo(view);
    expect(text(view)).toBe("---\nstato: aperto\nluogo: Torino\nfatto: true\nfonte: archivio\nanno: 2026\n---\nTesto");
  });

  it("con ancore e alias nel frontmatter non sposta righe: apre lo YAML sulla voce (revisione #421)", () => {
    const doc = "---\nbase: &b x\nb: 2\nc: 3\nd: 4\naltro: *b\n---\nTesto";
    const { view } = mount(doc);
    view.dom.querySelector<HTMLElement>(".cm-fub-page-props-more")!.click();
    keyButton(view, "altro").click();
    item("Metti in evidenza").click();
    expect(text(view)).toBe(doc);
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("altro: *b");
  });

  it("con quattro voci o meno sono tutte in evidenza: il menu non offre lo spostamento", () => {
    const { view } = mount("---\na: 1\nb: 2\n---\n");
    keyButton(view, "a").click();
    expect(item("evidenza")).toBeUndefined();
  });

  it("Togli dalla nota toglie la voce con le sue righe, e un annullo la rimette", () => {
    const { view } = mount("---\nluoghi:\n  - Torino\n  - Roma\nanno: 2026\n---\nTesto");
    keyButton(view, "luoghi").click();
    const remove = item("Togli dalla nota");
    expect(remove.dataset.danger).toBe("true");
    remove.click();
    expect(text(view)).toBe("---\nanno: 2026\n---\nTesto");
    undo(view);
    expect(text(view)).toBe("---\nluoghi:\n  - Torino\n  - Roma\nanno: 2026\n---\nTesto");
  });

  it("«Togli dalla nota» non toglie un valore cambiato mentre il menu era aperto, e lo dice", () => {
    const { view, notices } = mount(NOTE);
    keyButton(view, "luogo").click();
    const remove = item("Togli dalla nota");
    const at = text(view).indexOf("Torino");
    view.dispatch({ changes: { from: at, to: at + 6, insert: "Roma" } });
    remove.click();
    expect(text(view)).toBe(NOTE.replace("Torino", "Roma"));
    expect(notices).toEqual(["«luogo» è cambiata mentre il menu era aperto: ora vale «Roma» e resta nella nota."]);
  });

  describe("l'avviso «Tolta» con «Annulla» (testata #21, prototipo 2814)", () => {
    beforeEach(() => { toasts.calls.length = 0; });
    const lastToast = () => toasts.calls[toasts.calls.length - 1]!;

    it("dice quale proprietà è uscita, e «Annulla» la rimette al suo posto", () => {
      const { view } = mount(NOTE);
      keyButton(view, "luogo").click();
      item("Togli dalla nota").click();
      expect(text(view)).toBe("---\nstato: aperto\nfatto: true\nanno: 2026\nfonte: archivio\n---\nTesto");
      expect(lastToast().message).toBe("Tolta «luogo».");
      expect(lastToast().action?.label).toBe("Annulla");
      lastToast().action!.run();
      expect(text(view)).toBe(NOTE);
      expect(shown(view)).toContain("luogo");
    });

    it("l'ultima proprietà porta via il frontmatter, e «Annulla» la rimette", () => {
      const { view } = mount("---\nstato: aperto\n---\nTesto");
      keyButton(view, "stato").click();
      item("Togli dalla nota").click();
      expect(text(view)).toBe("Testo");
      lastToast().action!.run();
      expect(text(view)).toBe("---\nstato: aperto\n---\nTesto");
    });

    it("«Annulla» dopo aver scritto nel testo rimette la voce dov'era e tiene ciò che si è scritto", () => {
      const { view } = mount(NOTE);
      keyButton(view, "luogo").click();
      item("Togli dalla nota").click();
      view.dispatch({ changes: { from: view.state.doc.length, insert: " nuovo" }, userEvent: "input.type" });
      lastToast().action!.run();
      expect(text(view)).toBe(`${NOTE} nuovo`);
    });

    it("l'ultima proprietà torna anche dopo aver scritto nel testo", () => {
      const { view } = mount("---\nstato: aperto\n---\nTesto");
      keyButton(view, "stato").click();
      item("Togli dalla nota").click();
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "A" }, userEvent: "input.type" });
      lastToast().action!.run();
      expect(text(view)).toBe("---\nstato: aperto\n---\nA");
    });

    it("«Annulla» quando la chiave è stata riscritta non la raddoppia", () => {
      const { view } = mount(NOTE);
      keyButton(view, "luogo").click();
      item("Togli dalla nota").click();
      const after = text(view).replace("---\nTesto", "luogo: Milano\n---\nTesto");
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: after } });
      lastToast().action!.run();
      expect(text(view)).toBe(after);
    });
  });
});
