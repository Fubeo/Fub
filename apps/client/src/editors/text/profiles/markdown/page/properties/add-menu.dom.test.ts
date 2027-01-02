// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, undo } from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "../../grammar";
import { livePreview } from "../../livepreview";
import { liveReveal } from "../../../../live-reveal";
import { propertiesDisplay } from "../../../../properties-display";
import { blocksMode } from "../../blocks/index";
import { refreshPageHeader } from "../../blocks/page";
import type { BlocksOptions } from "../../blocks/handles";
import { addRows } from "./add-menu";
import { NO_TYPES, parsePropertyTypes, type PropertyTypes } from "./kind";
import { loadLazyParts } from "../../../../../../ui/lazy-part";
import { parsedView } from "../../test-support";

// I pezzi che arrivano con un `import()` (`ui/lazy-part.ts`) qui ci sono già,
// come dopo il riscaldamento: i gesti si guardano col loro codice.
beforeAll(loadLazyParts);

// «Aggiungi una proprietà» (testata #27–33, prototipo 2777, 2816–2820): un
// menu con la ricerca, mai il cursore nel frontmatter. La scelta scrive la
// voce vuota del tipo e ne apre l'editor.

const views: EditorView[] = [];
beforeEach(() => vi.stubGlobal("navigator", { language: "it" }));
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

interface Mounted {
  view: EditorView;
  declared: [string, string][];
  registry: { types: PropertyTypes };
}

/// Una nota con la testata; `typed` dà il registro dei tipi del vault, che
/// «Tipo» aggiorna (come `readSurfaceSettings` in `surface.ts`).
function mount(doc: string, typed: Record<string, string> | null = {}, options: Partial<BlocksOptions> = {}): Mounted {
  const registry = { types: typed ? parsePropertyTypes(JSON.stringify({ version: 1, types: typed })) : NO_TYPES };
  const declared: [string, string][] = [];
  const view: EditorView = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        propertiesDisplay.of("visible"),
        blocksMode({
          page: () => "Nota",
          propertyTypes: () => registry.types,
          ...(typed ? {
            setPropertyType: async (key: string, type: string) => {
              declared.push([key, type]);
              registry.types = parsePropertyTypes(JSON.stringify({ version: 1, types: { ...typed, [key]: type } }));
              refreshPageHeader(view);
              return null;
            },
          } : {}),
          ...options,
        }),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  return { view, declared, registry };
}

const text = (view: EditorView) => view.state.doc.toString();
const addButton = (view: EditorView) => view.dom.querySelector<HTMLElement>(".cm-fub-page-props-add")!;
const menu = () => document.querySelector<HTMLElement>(".cm-fub-prop-add");
const field = () => menu()!.querySelector<HTMLInputElement>(".cm-fub-prop-search input")!;
const rows = () => [...menu()!.querySelectorAll<HTMLElement>("[role=option]")].map((row) => row.textContent);
const option = (label: string) => [...menu()!.querySelectorAll<HTMLElement>("[role=option]")].find((row) => row.textContent?.startsWith(label))!;
const type = (value: string) => {
  field().value = value;
  field().dispatchEvent(new Event("input", { bubbles: true }));
};
const press = (target: Element, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
    await frame();
  }
};

const NOTE = "---\nstato: aperto\n---\nTesto";

describe("«Aggiungi una proprietà»", () => {
  it("apre un menu col campo del nome, e il testo della nota non cambia", () => {
    const { view } = mount(NOTE, { priorità: "select", avanzamento: "number", stato: "status" });
    addButton(view).click();
    expect(menu()).not.toBeNull();
    expect(document.activeElement).toBe(field());
    expect(field().placeholder).toBe("Nome della proprietà…");
    expect(text(view)).toBe(NOTE);
    // «Usate nel vault»: quelle del registro che la nota non ha, col tipo.
    expect(rows()).toEqual(["Usate nel vault", "prioritàSelezione", "avanzamentoNumero", "Oppure scrivi un nome e scegli il tipo"]);
    expect(menu()!.textContent).toContain("Il tipo di un nome vale per tutto il vault.");
  });

  it("Invio da tastiera sul pulsante apre lo stesso menu", () => {
    const { view } = mount(NOTE);
    // Un pulsante vero: Invio e Spazio danno il clic, e dice che apre un menu.
    expect(addButton(view).tagName).toBe("BUTTON");
    expect(addButton(view).getAttribute("aria-haspopup")).toBe("dialog");
    addButton(view).click();
    expect(addButton(view).getAttribute("aria-expanded")).toBe("true");
    expect(menu()).not.toBeNull();
    expect(text(view)).toBe(NOTE);
  });

  it("un nome nuovo propone «nome come…» e i tipi; Testo scrive la voce e ne apre il campo", async () => {
    const { view, declared } = mount(NOTE);
    addButton(view).click();
    type("Autore");
    expect(rows()[0]).toBe("«Autore» come…");
    expect(rows()).toContain("Testo");
    expect(rows()).toContain("Numero");
    press(field(), "Enter");
    expect(menu()).toBeNull();
    expect(text(view)).toBe("---\nstato: aperto\nAutore:\n---\nTesto");
    await settle();
    expect(declared).toEqual([]);
    expect(document.querySelector(".cm-fub-page-prop[data-key=Autore] input, .cm-fub-prop-popover input")).not.toBeNull();
    undo(view);
    expect(text(view)).toBe(NOTE);
  });

  it("un tipo Numero si dichiara nel vault e apre il campo del numero", async () => {
    const { view, declared } = mount(NOTE);
    addButton(view).click();
    type("pagine");
    option("Numero").click();
    expect(text(view)).toBe("---\nstato: aperto\npagine:\n---\nTesto");
    await settle();
    expect(declared).toEqual([["pagine", "number"]]);
    const row = view.dom.querySelector<HTMLElement>(".cm-fub-page-prop[data-key=pagine]")!;
    expect(row.dataset.kind).toBe("number");
    expect(row.querySelector("input")).not.toBeNull();
  });

  it("una proprietà suggerita prende il tipo del registro, senza dichiararlo di nuovo", async () => {
    const { view, declared } = mount(NOTE, { priorità: "select" });
    addButton(view).click();
    option("priorità").click();
    expect(text(view)).toBe("---\nstato: aperto\npriorità:\n---\nTesto");
    await settle();
    expect(declared).toEqual([]);
    expect(view.dom.querySelector<HTMLElement>(".cm-fub-page-prop[data-key=priorità]")!.dataset.kind).toBe("select");
  });

  it("un nome che il registro conosce non offre altri tipi; uno che la nota ha già apre la sua voce", async () => {
    const { view } = mount(NOTE, { priorità: "select" });
    addButton(view).click();
    type("priorità");
    expect(rows()).toEqual(["Usate nel vault", "prioritàSelezione"]);
    type("stato");
    expect(rows()[0]).toBe("«stato» c'è già: modificala");
    press(field(), "Enter");
    await settle();
    expect(text(view)).toBe(NOTE);
  });

  it("il nome scritto per intero sta prima di quelli che lo contengono: Invio aggiunge lui", () => {
    const names = ["data-inizio", "data-fine", "data-nascita", "data-uscita", "data-lettura", "data-consegna", "data"];
    const registry = parsePropertyTypes(JSON.stringify({ version: 1, types: Object.fromEntries(names.map((name) => [name, "date"])) }));
    const rows = addRows("data", { types: registry, current: () => undefined, declares: true });
    expect(rows.find((row) => row.kind !== "head")).toMatchObject({ kind: "used", key: "data" });
  });

  it("Esc chiude il menu e la nota resta com'era", () => {
    const { view } = mount(NOTE);
    addButton(view).click();
    type("Autore");
    press(field(), "Escape");
    expect(menu()).toBeNull();
    expect(text(view)).toBe(NOTE);
  });

  it("nella nota senza proprietà crea il frontmatter con la voce sola", async () => {
    const { view } = mount("Testo");
    addButton(view).click();
    type("Autore");
    press(field(), "Enter");
    expect(text(view)).toBe("---\nAutore:\n---\nTesto");
  });

  it("con la proprietà dietro «Altre N», la riga nuova si mostra e si apre", async () => {
    const doc = "---\na: 1\nb: 2\nc: 3\nd: 4\n---\nTesto";
    const { view } = mount(doc);
    addButton(view).click();
    type("e");
    option("Casella").click();
    expect(text(view)).toBe("---\na: 1\nb: 2\nc: 3\nd: 4\ne: false\n---\nTesto");
    await settle();
    const row = view.dom.querySelector<HTMLElement>(".cm-fub-page-prop[data-key=e]")!;
    expect(row).not.toBeNull();
    // Una casella prende il fuoco: il clic lo cambierebbe.
    expect(document.activeElement).toBe(row.querySelector(".cm-fub-page-prop-value"));
    expect(text(view)).toContain("e: false");
  });

  it("senza chi scrive il registro offre solo i tipi che una voce vuota dice da sé", () => {
    const { view } = mount(NOTE, null);
    addButton(view).click();
    type("Autore");
    expect(rows()).toEqual(["«Autore» come…", "Testo", "Casella", "Elenco"]);
  });
});
