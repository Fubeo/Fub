// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, undo } from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { liveReveal } from "../../../live-reveal";
import { propertiesDisplay, type PropertiesDisplay } from "../../../properties-display";
import { renderMarkdown } from "../render";
import { blocksMode } from "../blocks/index";
import { mountReadingHeader } from "./header";
import { mountMarkdown } from "../mount";
import { loadKatex } from "../math";
import { loadLazyParts } from "../../../../../ui/lazy-part";
import type { MarkdownResourceChange, MarkdownResources } from "../../../../../ui/markdown-resources";
import corpus from "../../../../../__fixtures__/corpus-syntax.json";
import skin from "../../../../../theme/scrittoio/skin.css?raw";
import { parsedView } from "../test-support";
import { commitFields, fieldsHold } from "../../../../../state/open-fields";

// La testata della pagina (T6, E3): la stessa in Scrittura e in Lettura.
// Copertina, icona, titolo, proprietà in evidenza, «Altre N», «Aggiungi una
// proprietà»; il file non cambia finché non si scrive.

const views: EditorView[] = [];
beforeEach(() => vi.stubGlobal("navigator", { language: "it" }));
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});
// La Lettura del corpus chiede KaTeX (`loadKatex`) e le righe delle proprietà
// scaldano i loro pezzi (`lazyPart`): `import()` che il caso non aspetta. Sotto
// carico arrivavano dopo la fine del file, e il primo `console` di un modulo
// arrivato tardi (l'avviso di KaTeX sul modo quirks) trovava il worker già in
// chiusura: «Closing rpc while "onUserConsoleLog" was pending» (#444). Prima di
// finire il file carica e aspetta KaTeX e ogni pezzo pigro creato dai moduli
// che importa, chiesto o no da un caso: né `loadKatex` né `lazyPart` dicono
// quali richieste sono già partite, e così ciò che i casi hanno chiesto
// arriva di sicuro dentro il file.
afterAll(async () => {
  await Promise.all([loadKatex(), loadLazyParts()]);
});

const NOTE = [
  "---",
  "icon: 🌱",
  "cover: img/mare.png",
  "tipo: Progetto",
  "stato: In corso",
  "scadenza: 2027-03-20",
  "persone: [Anna, Luca]",
  "luogo: Biblioteca",
  "budget:",
  "---",
  "Primo paragrafo.",
  "",
  "Secondo.",
].join("\n");

function mount(doc: string, display: PropertiesDisplay = "visible", readOnly = false): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        propertiesDisplay.of(display),
        EditorState.readOnly.of(readOnly),
        blocksMode({ page: () => "Nota", rename: async () => null }),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  return view;
}

const header = (view: EditorView) => view.dom.querySelector<HTMLElement>(".cm-fub-page")!;
const rows = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>(".cm-fub-page-prop")].map((row) => row.dataset.key);
const toggle = (root: ParentNode) => root.querySelector<HTMLButtonElement>(".cm-fub-page-props-more");
const press = (target: HTMLElement, key: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));

describe("la testata in Scrittura", () => {
  it("mette in ordine copertina, icona, titolo, proprietà e poi il testo", () => {
    const view = mount(NOTE);
    const root = header(view);
    const order = [...root.children].map((child) => child.className.split(" ")[0]);
    expect(order).toEqual(["cm-fub-page-cover", "cm-fub-page-icon", "cm-fub-page-tools", "cm-fub-page-title", "cm-fub-page-props"]);
    expect(rows(root)).toEqual(["tipo", "stato", "scadenza", "persone"]);
    expect(toggle(root)?.textContent).toBe("Altre 2 proprietà");
    expect(root.querySelector(".cm-fub-page-props-add")?.textContent).toBe("Aggiungi una proprietà");
    // Il frontmatter sta tutto nella testata: lo YAML non si vede.
    expect(view.contentDOM.textContent).not.toContain("tipo: Progetto");
    expect(view.contentDOM.textContent).toContain("Primo paragrafo.");
  });

  it("«Altre N» apre il resto, e resta aperto quando la testata si rifà", () => {
    const view = mount(NOTE);
    toggle(header(view))!.click();
    expect(rows(header(view))).toEqual(["tipo", "stato", "scadenza", "persone", "luogo", "budget"]);
    expect(toggle(header(view))?.getAttribute("aria-expanded")).toBe("true");
    expect(header(view).querySelector("[data-key=budget] .cm-fub-page-prop-value")?.textContent).toBe("Vuoto");
    // Una modifica al frontmatter (da un altro riquadro) rifà la testata.
    const at = view.state.doc.toString().indexOf("Biblioteca");
    view.dispatch({ changes: { from: at, to: at + "Biblioteca".length, insert: "Archivio" } });
    expect(header(view).querySelector("[data-key=luogo] .cm-fub-page-prop-value")?.textContent).toBe("Archivio");
    expect(toggle(header(view))?.getAttribute("aria-expanded")).toBe("true");
  });

  it("dopo «Altre N» il fuoco resta sul pulsante, anche quando la testata si rifà", () => {
    const view = mount(NOTE);
    toggle(header(view))!.focus();
    toggle(header(view))!.click();
    expect(document.activeElement).toBe(toggle(header(view)));
    expect(toggle(header(view))?.textContent).toBe("Meno proprietà");
    const at = view.state.doc.toString().indexOf("Biblioteca");
    view.dispatch({ changes: { from: at, to: at + "Biblioteca".length, insert: "Archivio" } });
    expect(document.activeElement).toBe(toggle(header(view)));
    toggle(header(view))!.click();
    expect(document.activeElement).toBe(toggle(header(view)));
    expect(toggle(header(view))?.getAttribute("aria-expanded")).toBe("false");
  });

  it("in `hidden` le proprietà stanno tutte dietro «Altre N»", () => {
    const view = mount(NOTE, "hidden");
    expect(rows(header(view))).toEqual([]);
    expect(toggle(header(view))?.textContent).toBe("Altre 6 proprietà");
    toggle(header(view))!.click();
    expect(rows(header(view))).toHaveLength(6);
  });

  it("in `source` lo YAML resta sotto il titolo, e nessuna riga di proprietà", () => {
    const view = mount(NOTE, "source");
    expect(header(view).querySelector(".cm-fub-page-props")).toBeNull();
    expect(view.contentDOM.textContent).toContain("tipo: Progetto");
  });

  it("un valore che la testata non sa riscrivere apre lo YAML sulla sua riga, e la testata cede il posto", () => {
    // Un commento in coda: riscriverlo lo perderebbe (T8 scrive solo le voci semplici).
    const view = mount(NOTE.replace("stato: In corso", "stato: In corso # da rivedere"));
    header(view).querySelector<HTMLElement>("[data-key=stato] .cm-fub-page-prop-value")!.click();
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    expect(line.text).toBe("stato: In corso # da rivedere");
    expect(view.state.selection.main.head).toBe(line.to);
    expect(header(view).querySelector(".cm-fub-page-props")).toBeNull();
    expect(view.contentDOM.textContent).toContain("stato: In corso");
  });

  it("«Aggiungi una proprietà» apre il suo menu (`add-menu.dom.test.ts`); «Aggiungi una descrizione» scrive la voce e ci porta dentro", async () => {
    const view = mount("---\nstato: aperto\n---\nTesto");
    header(view).querySelector<HTMLElement>(".cm-fub-page-props-add")!.click();
    // Il menu, non il cursore nel frontmatter: la nota non cambia.
    expect(view.state.doc.toString()).toBe("---\nstato: aperto\n---\nTesto");
    await vi.waitFor(() => expect(document.querySelector(".cm-fub-prop-add")).not.toBeNull());
    (document.querySelector(".cm-fub-prop-add input") as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    const add = [...header(view).querySelectorAll<HTMLElement>(".cm-fub-page-tool")]
      .find((button) => button.textContent === "Aggiungi una descrizione");
    add!.click();
    expect(view.state.doc.toString()).toContain("description: \n---\nTesto");
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("description: ");
  });

  it("la copertina riposizionata scrive `cover-y:`, e le righe `---` restano protette", () => {
    const view = mount(NOTE);
    const cover = header(view).querySelector<HTMLElement>(".cm-fub-page-cover")!;
    [...cover.querySelectorAll<HTMLElement>(".cm-fub-page-cover-tool")].find((b) => b.textContent === "Riposiziona")!.click();
    press(cover, "ArrowUp");
    press(cover, "Enter");
    expect(view.state.doc.toString()).toContain("budget:\ncover-y: 55\n---\n");
    // Una battuta prima dell'apertura scende sotto la chiusura, come prima.
    view.dispatch({ changes: { from: 0, insert: "x" }, userEvent: "input.type" });
    expect(view.state.doc.toString()).toMatch(/^---\n[^]*\n---\nxPrimo paragrafo\./);
  });

  it("↓ dal titolo passa per le proprietà e arriva al testo; ↑ dalla prima riga torna su", () => {
    const view = mount(NOTE);
    const root = header(view);
    const title = root.querySelector<HTMLTextAreaElement>(".cm-fub-page-title")!;
    title.focus();
    press(title, "ArrowDown");
    expect(document.activeElement?.closest("[data-key]")?.getAttribute("data-key")).toBe("tipo");
    for (let i = 0; i < 3; i++) press(document.activeElement as HTMLElement, "ArrowDown");
    expect(document.activeElement?.closest("[data-key]")?.getAttribute("data-key")).toBe("persone");
    press(document.activeElement as HTMLElement, "ArrowDown");
    expect(document.activeElement).toBe(toggle(root));
    press(document.activeElement as HTMLElement, "ArrowDown");
    expect(document.activeElement?.classList.contains("cm-fub-page-props-add")).toBe(true);
    press(document.activeElement as HTMLElement, "ArrowDown");
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("Primo paragrafo.");
    // ↑ dalla prima riga del testo: l'ultima voce della testata.
    const up = new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true });
    expect(runScopeHandlers(view, up, "editor")).toBe(true);
    expect(document.activeElement?.classList.contains("cm-fub-page-props-add")).toBe(true);
    press(document.activeElement as HTMLElement, "ArrowUp");
    expect(document.activeElement).toBe(toggle(header(view)));
  });

  it("senza frontmatter: il titolo, «Aggiungi una proprietà» e il testo", () => {
    const view = mount("Solo testo.");
    const root = header(view);
    expect(rows(root)).toEqual([]);
    expect(toggle(root)).toBeNull();
    expect(root.querySelector(".cm-fub-page-props-add")).not.toBeNull();
    expect(root.querySelector(".cm-fub-page-cover")).toBeNull();
  });

  it("il titolo svuotato dice «Senza titolo», come il prototipo", () => {
    const view = mount("Solo testo.");
    const title = header(view).querySelector<HTMLTextAreaElement>(".cm-fub-page-title")!;
    expect(title.placeholder).toBe("Senza titolo");
  });

  it("un frontmatter illeggibile resta YAML sotto il titolo, e la testata lo dice", () => {
    const view = mount("---\ntitolo senza due punti\nstato: aperto\n---\nTesto");
    const root = header(view);
    expect(root.querySelector(".cm-fub-page-unreadable")?.getAttribute("role")).toBe("note");
    expect(rows(root)).toEqual([]);
    expect(view.contentDOM.textContent).toContain("titolo senza due punti");
  });

  it("in sola lettura si guarda: niente strumenti, niente «Aggiungi», valori non cliccabili", () => {
    const view = mount(NOTE, "visible", true);
    const root = header(view);
    expect(root.querySelector(".cm-fub-page-tools")).toBeNull();
    expect(root.querySelector(".cm-fub-page-props-add")).toBeNull();
    expect(root.querySelector("button.cm-fub-page-prop-value")).toBeNull();
    expect(root.querySelector(".cm-fub-page-cover-tools")).toBeNull();
    expect(toggle(root)).not.toBeNull();
  });

  it("nel titolo Invio, Esc e ↓ che chiudono una composizione (WebKit: codice 229) restano del metodo d'immissione", () => {
    const view = mount(NOTE);
    const title = header(view).querySelector<HTMLTextAreaElement>(".cm-fub-page-title")!;
    const before = view.state.doc.toString();
    title.focus();
    title.value = "Nota nuova";
    for (const key of ["Enter", "Escape", "ArrowDown"]) {
      expect(press(title, key, { keyCode: 229 }), key).toBe(true);
    }
    expect(document.activeElement).toBe(title);
    expect(title.value).toBe("Nota nuova");
    expect(view.state.doc.toString()).toBe(before);
    press(title, "Escape");
    expect(title.value).not.toBe("Nota nuova");
    expect(document.activeElement).not.toBe(title);
  });

  it("una battuta nel testo non rifà la testata", () => {
    const view = mount(NOTE);
    const before = header(view);
    view.dispatch({ changes: { from: view.state.doc.length, insert: "x" }, userEvent: "input.type" });
    expect(header(view)).toBe(before);
  });

  it("il titolo che si sta scrivendo resta quando il frontmatter cambia da fuori", () => {
    const view = mount(NOTE);
    const title = header(view).querySelector<HTMLTextAreaElement>(".cm-fub-page-title")!;
    title.focus();
    title.value = "Nota nuova";
    title.setSelectionRange(2, 4);
    const at = view.state.doc.toString().indexOf("Biblioteca");
    view.dispatch({ changes: { from: at, to: at + "Biblioteca".length, insert: "Archivio" } });
    const after = header(view).querySelector<HTMLTextAreaElement>(".cm-fub-page-title")!;
    expect(after.value).toBe("Nota nuova");
    expect(document.activeElement).toBe(after);
    expect([after.selectionStart, after.selectionEnd]).toEqual([2, 4]);
    // L'uscita del campo vecchio non ha rinominato: il titolo aspetta Invio.
    expect(view.state.doc.toString()).toContain("luogo: Archivio");
  });

  it("un riquadro aperto resta aperto quando il frontmatter cambia, e la testata si rifà alla chiusura", () => {
    const view = mount(NOTE);
    header(view).querySelector<HTMLElement>(".cm-fub-page-icon")!.click();
    const picker = () => document.querySelector(".cm-fub-page-popover");
    expect(picker()).not.toBeNull();
    const at = view.state.doc.toString().indexOf("Biblioteca");
    view.dispatch({ changes: { from: at, to: at + "Biblioteca".length, insert: "Archivio" } });
    expect(picker()).not.toBeNull();
    press(document.activeElement as HTMLElement, "Escape");
    expect(picker()).toBeNull();
    toggle(header(view))!.click();
    expect(header(view).querySelector("[data-key=luogo] .cm-fub-page-prop-value")?.textContent).toBe("Archivio");
  });

  it("riposizionata la copertina, il fuoco torna a «Riposiziona», con Invio e con Esc", () => {
    const view = mount(NOTE);
    const reposition = () => [...header(view).querySelectorAll<HTMLElement>(".cm-fub-page-cover-tool")].find((b) => b.textContent === "Riposiziona")!;
    reposition().click();
    const cover = header(view).querySelector<HTMLElement>(".cm-fub-page-cover")!;
    expect(cover.getAttribute("role")).toBe("slider");
    expect(cover.getAttribute("aria-orientation")).toBe("vertical");
    press(cover, "Escape");
    expect(document.activeElement).toBe(reposition());
    reposition().click();
    press(header(view).querySelector<HTMLElement>(".cm-fub-page-cover")!, "ArrowDown");
    press(header(view).querySelector<HTMLElement>(".cm-fub-page-cover")!, "Enter");
    expect(view.state.doc.toString()).toContain("cover-y: 45");
    // La testata si è rifatta con la posizione nuova: il fuoco è sul pulsante nuovo.
    expect(document.activeElement).toBe(reposition());
  });

  it("la copertina cambiata o tolta non lascia la posizione di quella di prima, in un passo d'annullamento", () => {
    const doc = "---\ncover: foto.jpg\nstato: aperto\ncover-y: 80\n---\nTesto";
    const dialog = (view: EditorView, name: string, value?: string) => {
      [...header(view).querySelectorAll<HTMLElement>(".cm-fub-page-cover-tool")].find((b) => b.textContent === "Cambia copertina")!.click();
      const field = document.querySelector<HTMLInputElement>(".cm-fub-page-popover input")!;
      if (value !== undefined) {
        field.value = value;
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
      [...document.querySelectorAll<HTMLElement>(".cm-fub-page-popover .cm-fub-page-tool")].find((b) => b.textContent === name)!.click();
    };
    const view = mount(doc);
    dialog(view, "Usa");
    expect(view.state.doc.toString()).toBe(doc);
    dialog(view, "Usa", "altra.jpg");
    expect(view.state.doc.toString()).toBe("---\ncover: altra.jpg\nstato: aperto\n---\nTesto");
    undo(view);
    expect(view.state.doc.toString()).toBe(doc);
    dialog(view, "Togli la copertina");
    expect(view.state.doc.toString()).toBe("---\nstato: aperto\n---\nTesto");
    undo(view);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("«Usa» con la copertina che c'era non riscrive niente, nemmeno col commento in coda", () => {
    const doc = "---\ncover: foto.jpg # dalla gita\n---\nTesto";
    const view = mount(doc);
    [...header(view).querySelectorAll<HTMLElement>(".cm-fub-page-cover-tool")].find((b) => b.textContent === "Cambia copertina")!.click();
    const use = [...document.querySelectorAll<HTMLElement>(".cm-fub-page-popover .cm-fub-page-tool")].find((b) => b.textContent === "Usa")!;
    use.click();
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("una voce con un'ancora o un commento non si riscrive: il gesto apre lo YAML su di lei", () => {
    const doc = "---\ncover: &img foto.jpg\nog: *img\ncssclasses: [wide] # mie\n---\nTesto";
    const view = mount(doc);
    [...header(view).querySelectorAll<HTMLElement>(".cm-fub-page-cover-tool")].find((b) => b.textContent === "Cambia copertina")!.click();
    const field = document.querySelector<HTMLInputElement>(".cm-fub-page-popover input")!;
    field.value = "altra.jpg";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    [...document.querySelectorAll<HTMLElement>(".cm-fub-page-popover .cm-fub-page-tool")].find((b) => b.textContent === "Usa")!.click();
    expect(view.state.doc.toString()).toBe(doc);
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("cover: &img foto.jpg");
    // Il menu «⋯» con le classi commentate: lo stesso.
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    header(view).querySelector<HTMLElement>(".cm-fub-page-more")!.click();
    const small = [...document.querySelectorAll<HTMLElement>(".cm-fub-block-menu [role=menuitemcheckbox]")].find((row) => row.textContent?.includes("Testo piccolo"))!;
    small.click();
    expect(view.state.doc.toString()).toBe(doc);
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("cssclasses: [wide] # mie");
  });

  it("un frontmatter illeggibile: nessuno strumento scrive, e lo dice anche con `source`", () => {
    const doc = "---\nicon: 🌱\ncover: mare.png\ntitolo: a: b\n---\nTesto";
    const view = mount(doc);
    const root = header(view);
    expect(root.querySelector(".cm-fub-page-unreadable")).not.toBeNull();
    expect(root.querySelector(".cm-fub-page-tools")).toBeNull();
    expect(root.querySelector(".cm-fub-page-cover-tools")).toBeNull();
    expect(root.querySelector<HTMLButtonElement>("button.cm-fub-page-icon")?.disabled).toBe(true);
    expect(root.querySelector(".cm-fub-page-props-add")).toBeNull();
    const source = mount(doc, "source");
    expect(header(source).querySelector(".cm-fub-page-unreadable")).not.toBeNull();
    // Un blocco `---` che non è una mappa: il modello lo tiene com'è, la
    // testata non ne scrive un altro sopra.
    const bare = mount("---\nsolo del testo\n---\nTesto");
    expect(header(bare).querySelector(".cm-fub-page-unreadable")).not.toBeNull();
    expect(header(bare).querySelector(".cm-fub-page-tools")).toBeNull();
  });

  it("senza la riga dei dati le etichette sono una proprietà, e una chiave doppia una riga sola", () => {
    const view = mount("---\ntags: [mostra]\nstato: a\nstato: b\n---\nTesto");
    expect(rows(header(view))).toEqual(["tags", "stato"]);
    expect(header(view).querySelector("[data-key=stato] .cm-fub-page-prop-value")?.textContent).toBe("b");
  });

  it("una copertina a tinta unita: il colore, e niente «Riposiziona»", () => {
    const view = mount("---\ncover: \"#a3c4f3\"\n---\nTesto");
    const cover = header(view).querySelector<HTMLElement>(".cm-fub-page-cover")!;
    expect(cover.dataset.color).toBe("true");
    expect(cover.style.backgroundColor).not.toBe("");
    expect(cover.querySelector("img")).toBeNull();
    expect([...cover.querySelectorAll(".cm-fub-page-cover-tool")].map((b) => b.textContent)).toEqual(["Cambia copertina"]);
  });
});

function reading(doc: string, display: PropertiesDisplay = "visible") {
  const element = document.createElement("div");
  element.innerHTML = renderMarkdown(doc).html;
  document.body.append(element);
  const before = element.innerHTML;
  const state = EditorState.create({ doc, extensions: [EditorState.readOnly.of(false)] });
  let open = false;
  const unmount = mountReadingHeader(element, state, { page: () => "Nota" }, display, {
    get open() { return open; },
    set: (value) => { open = value; },
  });
  return { element, before, unmount };
}

describe("la testata in Lettura", () => {
  it("è la stessa: in cima, col titolo come intestazione e le stesse proprietà", () => {
    const { element } = reading(NOTE);
    const root = element.firstElementChild as HTMLElement;
    expect(root.classList.contains("cm-fub-page")).toBe(true);
    const title = root.querySelector(".cm-fub-page-title")!;
    expect(title.getAttribute("role")).toBe("heading");
    expect(title.textContent).toBe("Nota");
    expect(rows(root)).toEqual(["tipo", "stato", "scadenza", "persone"]);
    expect(root.querySelector("button.cm-fub-page-prop-value")).toBeNull();
    expect(root.querySelector(".cm-fub-page-props-add")).toBeNull();
    expect(root.querySelector(".cm-fub-page-tools")).toBeNull();
    toggle(root)!.click();
    expect(rows(root)).toHaveLength(6);
    // Lo YAML reso non si ripete sotto: lo nasconde la pelle, con
    // l'attributo del contenitore.
    expect(element.dataset.pageProps).toBe("header");
    expect(element.querySelector(":scope > .block-frontmatter-unparsed")).not.toBeNull();
  });

  it("in `source` e quando non si legge, lo YAML resta sotto il titolo", () => {
    expect(reading(NOTE, "source").element.dataset.pageProps).toBeUndefined();
    const bad = reading("---\ntitolo senza due punti\nstato: aperto\n---\nTesto");
    expect(bad.element.querySelector(".cm-fub-page-unreadable")).not.toBeNull();
    expect(bad.element.dataset.pageProps).toBeUndefined();
  });

  it("resta in cima quando la resa si rifà da sé, con la riga dei dati", () => {
    const doc = `${NOTE}\n\n![[Altra nota]]`;
    let changed: ((change: MarkdownResourceChange) => void) | null = null;
    const resources = {
      documentId: "nota.md",
      match: () => undefined,
      embed: () => new Promise(() => {}),
      subscribe: (listener: (change: MarkdownResourceChange) => void) => {
        changed = listener;
        return () => { changed = null; };
      },
      invalidate: () => {},
      release: () => {},
    } as unknown as MarkdownResources;
    const element = document.createElement("div");
    document.body.append(element);
    const unmountBody = mountMarkdown(element, renderMarkdown(doc).html, { resources });
    const state = EditorState.create({ doc });
    const unmountHeader = mountReadingHeader(element, state, { page: () => "Nota" }, "visible", { open: false, set: () => {} });
    const root = element.querySelector(":scope > .cm-fub-page")!;
    const facts = document.createElement("div");
    facts.className = "note-facts";
    root.append(facts);
    expect(element.querySelector(".embed[data-embed-page]")).not.toBeNull();
    changed!("embeds");
    expect(element.firstElementChild).toBe(root);
    expect(root.querySelector(".note-facts")).toBe(facts);
    expect(element.dataset.pageProps).toBe("header");
    unmountHeader();
    unmountBody();
  });

  it("smontata, la resa torna com'era", () => {
    const { element, before, unmount } = reading(NOTE);
    unmount();
    expect(element.innerHTML).toBe(before);
  });
});

describe("«Collegata da» (#479)", () => {
  const GROUP = [{ key: "libri", docs: ["Libri/Dune.md", "Libri/Fondazione.md"], more: 3 }];
  const port = () => ({ search: async () => [], open: vi.fn() });

  function mountLinked(doc: string, linkers = GROUP, display: PropertiesDisplay = "visible") {
    const relations = port();
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        extensions: [
          markdown({ base: markdownGrammar }),
          livePreview({ openWikilink() {}, searchTag() {} }),
          Prec.highest(liveReveal.of("mai")),
          propertiesDisplay.of(display),
          blocksMode({ page: () => "Nota", rename: async () => null, relations, relationLinkers: () => linkers }),
        ],
      }),
    });
    parsedView(view);
    views.push(view);
    return { view, relations };
  }

  const linked = (root: ParentNode) => root.querySelector<HTMLElement>(".cm-fub-page-prop[data-linkers]");

  it("in Scrittura: una riga di sola lettura in fondo, coi nomi che aprono la nota", () => {
    const { view, relations } = mountLinked(NOTE);
    const root = header(view);
    expect(rows(root)).toEqual(["tipo", "stato", "scadenza", "persone", "libri"]);
    const row = linked(root)!;
    expect(row.dataset.kind).toBe("relation");
    expect(row.dataset.key).toBe("libri");
    // La chiave è un testo anche in Scrittura: niente menu, niente editor.
    const key = row.querySelector(".cm-fub-page-prop-key")!;
    expect(key.tagName).toBe("SPAN");
    expect(key.textContent).toBe("Collegata da · libri");
    expect(key.getAttribute("title"), "la colonna stretta taglia l'etichetta").toBe("Collegata da · libri");
    expect(row.querySelector("button")).toBeNull();
    expect(row.querySelector(".cm-fub-page-prop-value")!.textContent).toBe("Dune, Fondazione e altre 3");
    const names = [...row.querySelectorAll<HTMLAnchorElement>("a.cm-fub-prop-rel")];
    expect(names.map((name) => name.dataset.link)).toEqual(["[[Libri/Dune]]", "[[Libri/Fondazione]]"]);
    names[0]!.click();
    expect(relations.open).toHaveBeenCalledWith("[[Libri/Dune]]");
    // «Altre N» conta solo le voci del file; la riga resta in fondo.
    expect(toggle(root)?.textContent).toBe("Altre 2 proprietà");
    toggle(root)!.click();
    expect(rows(header(view))).toEqual(["tipo", "stato", "scadenza", "persone", "luogo", "budget", "libri"]);
  });

  it("una nota senza proprietà ma legata mostra la sezione, anche in Lettura", () => {
    const { view } = mountLinked("Solo testo.", [{ key: "libri", docs: ["Io.md"], more: 0 }]);
    expect(linked(header(view))?.textContent).toContain("Io");
    const element = document.createElement("div");
    document.body.append(element);
    const relations = port();
    const unmount = mountReadingHeader(element, EditorState.create({ doc: "Solo testo." }), {
      page: () => "Nota",
      relations,
      relationLinkers: () => [{ key: "libri", docs: ["Io.md"], more: 1 }],
    }, "visible", { open: false, set: () => {} });
    const row = linked(element)!;
    expect(row.querySelector(".cm-fub-page-prop-value")!.textContent).toBe("Io e un'altra");
    row.querySelector<HTMLElement>("a.cm-fub-prop-rel")!.click();
    expect(relations.open).toHaveBeenCalledWith("[[Io]]");
    unmount();
  });

  it("in `hidden` sta dietro «Altre N», che non cambia numero; in `source` non c'è", () => {
    const hidden = header(mountLinked(NOTE, GROUP, "hidden").view);
    expect(linked(hidden)).toBeNull();
    expect(toggle(hidden)?.textContent).toBe("Altre 6 proprietà");
    toggle(hidden)!.click();
    expect(linked(hidden)).not.toBeNull();
    expect(header(mountLinked(NOTE, GROUP, "source").view).querySelector(".cm-fub-page-props")).toBeNull();
  });

  it("senza gruppi non c'è nessuna riga in più", () => {
    const root = header(mountLinked(NOTE, []).view);
    expect(linked(root)).toBeNull();
    expect(rows(root)).toEqual(["tipo", "stato", "scadenza", "persone"]);
  });
});

describe("sul corpus", () => {
  const cases = (corpus as { name: string; source: string }[]);

  // Tutto il corpus, in tre modi e in due viste: sotto il carico della CI va
  // oltre i 5 s di default.
  it("la testata non cambia un byte del file, in Scrittura e in Lettura", () => {
    for (const { name, source } of cases) {
      for (const display of ["visible", "hidden", "source"] as const) {
        const view = mount(source, display);
        // Il buffer tiene gli a capo LF: è il confronto della sessione col file.
        const buffer = EditorState.create({ doc: source }).doc.toString();
        toggle(header(view))?.click();
        expect(view.state.doc.toString(), `${name} (${display})`).toBe(buffer);
        view.destroy();
        views.splice(views.indexOf(view), 1);
        const { element, before, unmount } = reading(source, display);
        element.querySelector<HTMLElement>(".cm-fub-page-props-more")?.click();
        unmount();
        expect(element.innerHTML, `${name} (${display})`).toBe(before);
        element.remove();
      }
    }
  }, 30_000);
});

describe("la testata misurata da CodeMirror", () => {
  // CodeMirror misura un widget di blocco col suo riquadro, senza margini: un
  // margine di un figlio che uscisse dalla testata (il filo sotto la riga dei
  // dati, la copertina nel margine di cima) le toglierebbe altezza nella
  // mappa, e `posAtCoords` darebbe la riga dopo quella sotto il puntatore.
  it("tiene dentro di sé i margini dei figli", () => {
    const rule = /(?:^|\n)\.cm-fub-page \{([^}]*)\}/.exec(skin.replace(/\/\*[\s\S]*?\*\//g, ""));
    expect(rule?.[1]).toMatch(/display:\s*flow-root;/);
  });

  // `.cm-content` non si stringe (flex-shrink 0 di CodeMirror): una misura
  // più larga del foglio (104 + 96 px di margine, `ch` del carattere non
  // ancora arrivato) lo farebbe uscire a destra, e il filo dei titoli
  // troverebbe chiuso il margine dove sta.
  it("la colonna del testo non esce mai dal foglio", () => {
    const widths = [...skin.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.cm-content \{[^}]*?max-width:\s*([^;]+);/g)].map((match) => match[1]!);
    expect(widths.length).toBeGreaterThanOrEqual(5);
    expect(widths.filter((width) => width.includes("--content-width") && !width.startsWith("min(100%,"))).toEqual([]);
  });
});

describe("la riga degli strumenti della testata", () => {
  // Una riga sola (28 px, come nel prototipo): ciò che non ci sta si nasconde
  // dalla fine e il menu «⋯» lo offre. La larghezza è finta: 300 px di riga,
  // 120 per strumento, 30 per «⋯», 2 di spazio fra l'uno e l'altro.
  function fakeWidths(row: number): () => void {
    const proto = HTMLElement.prototype;
    const scroll = Object.getOwnPropertyDescriptor(proto, "scrollWidth");
    const client = Object.getOwnPropertyDescriptor(proto, "clientWidth");
    const used = (tools: Element) => {
      const shown = [...tools.children].filter((child) => !(child as HTMLElement).hidden);
      return shown.reduce((sum, child) => sum + (child.classList.contains("cm-fub-page-more") ? 30 : 120), 0) + 2 * Math.max(0, shown.length - 1);
    };
    Object.defineProperty(proto, "scrollWidth", { configurable: true, get(this: HTMLElement) { return this.classList.contains("cm-fub-page-tools") ? Math.max(row, used(this)) : 0; } });
    Object.defineProperty(proto, "clientWidth", { configurable: true, get(this: HTMLElement) { return this.classList.contains("cm-fub-page-tools") ? row : 0; } });
    return () => {
      if (scroll) Object.defineProperty(proto, "scrollWidth", scroll);
      else Reflect.deleteProperty(proto, "scrollWidth");
      if (client) Object.defineProperty(proto, "clientWidth", client);
      else Reflect.deleteProperty(proto, "clientWidth");
    };
  }

  /// L'osservatore delle misure come nel browser: chiama chi osserva un
  /// elemento quando il layout gli ha dato una misura (`layout()`), mai per
  /// un elemento fuori dal documento. Quello di happy-dom non chiama mai.
  function fakeObserver(): { layout: () => void; restore: () => void } {
    const original = globalThis.ResizeObserver;
    const watched: Array<{ callback: ResizeObserverCallback; target: Element; observer: ResizeObserver }> = [];
    class LayoutObserver {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element): void {
        watched.push({ callback: this.callback, target, observer: this as unknown as ResizeObserver });
      }
      unobserve(): void {}
      disconnect(): void {
        for (let i = watched.length - 1; i >= 0; i -= 1) if (watched[i]!.observer === (this as unknown as ResizeObserver)) watched.splice(i, 1);
      }
    }
    globalThis.ResizeObserver = LayoutObserver as unknown as typeof ResizeObserver;
    return {
      layout: () => {
        for (const { callback, target, observer } of [...watched]) {
          if (target.isConnected) callback([{ target } as ResizeObserverEntry], observer);
        }
      },
      restore: () => {
        globalThis.ResizeObserver = original;
      },
    };
  }

  it("non misura la riga finché è fuori dal documento: la misura il primo layout", () => {
    const restore = fakeWidths(300);
    const observer = fakeObserver();
    // Ogni lettura di `scrollWidth` su una riga staccata: in WebKit rifà
    // stile e layout di tutto il documento, per una misura che vale zero.
    const proto = HTMLElement.prototype;
    const faked = Object.getOwnPropertyDescriptor(proto, "scrollWidth")!;
    let detachedReads = 0;
    Object.defineProperty(proto, "scrollWidth", {
      configurable: true,
      get(this: HTMLElement) {
        if (this.classList.contains("cm-fub-page-tools") && !this.isConnected) detachedReads += 1;
        return faked.get!.call(this) as number;
      },
    });
    try {
      const view = mount("---\nstato: aperto\n---\nTesto");
      expect(detachedReads).toBe(0);
      observer.layout();
      const hidden = [...header(view).querySelectorAll<HTMLButtonElement>(".cm-fub-page-tool")].map((button) => button.hidden);
      expect(hidden).toEqual([false, false, true, false]);
    } finally {
      Object.defineProperty(proto, "scrollWidth", faked);
      observer.restore();
      restore();
    }
  });

  it("nasconde dalla fine ciò che non ci sta, e «⋯» lo offre e lo fa", () => {
    const restore = fakeWidths(300);
    const observer = fakeObserver();
    try {
      const view = mount("---\nstato: aperto\n---\nTesto");
      observer.layout();
      const tools = [...header(view).querySelectorAll<HTMLButtonElement>(".cm-fub-page-tool")];
      expect(tools.map((button) => [button.getAttribute("aria-label") ?? button.textContent, button.hidden])).toEqual([
        ["Aggiungi un'icona", false],
        ["Aggiungi una copertina", false],
        ["Aggiungi una descrizione", true],
        ["Le opzioni della pagina", false],
      ]);
      header(view).querySelector<HTMLButtonElement>(".cm-fub-page-more")!.click();
      const items = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
      expect(items.map((item) => item.textContent)).toEqual(["Aggiungi una descrizione"]);
      expect(items[0]!.hasAttribute("aria-checked")).toBe(false);
      items[0]!.click();
      expect(view.state.doc.toString()).toContain("description: \n---\nTesto");
    } finally {
      observer.restore();
      restore();
    }
  });

  it("se la testata si è rifatta sotto il menu «⋯», la voce scelta si fa sulla testata nuova", () => {
    const restore = fakeWidths(300);
    const observer = fakeObserver();
    try {
      const view = mount("---\nstato: aperto\n---\nTesto");
      observer.layout();
      header(view).querySelector<HTMLButtonElement>(".cm-fub-page-more")!.click();
      // Arriva un frontmatter diverso (un altro riquadro, la sincronia).
      view.dispatch({ changes: { from: view.state.doc.toString().indexOf("aperto"), to: view.state.doc.toString().indexOf("aperto") + 6, insert: "chiuso" } });
      document.querySelector<HTMLElement>("[role=menuitem]")!.click();
      expect(view.state.doc.toString()).toContain("stato: chiuso\ndescription: \n---\nTesto");
    } finally {
      observer.restore();
      restore();
    }
  });

  it("con posto per tutti non nasconde niente, e il menu ha solo le opzioni della pagina", () => {
    const restore = fakeWidths(600);
    const observer = fakeObserver();
    try {
      const view = mount("---\nstato: aperto\n---\nTesto");
      observer.layout();
      expect([...header(view).querySelectorAll<HTMLButtonElement>(".cm-fub-page-tool")].some((button) => button.hidden)).toBe(false);
      header(view).querySelector<HTMLButtonElement>(".cm-fub-page-more")!.click();
      expect(document.querySelectorAll("[role=menuitem]")).toHaveLength(0);
      expect(document.querySelectorAll("[role=menuitemcheckbox]").length).toBeGreaterThan(0);
    } finally {
      observer.restore();
      restore();
    }
  });
});

// UX-206: ogni riquadro della testata chiuso con Esc rende il fuoco al
// pulsante che l'ha aperto, anche quando la testata nel frattempo si è rifatta.
describe("Esc nei riquadri della testata", () => {
  const byText = (text: string) => (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLElement>(".cm-fub-page-tool")].find((button) => button.textContent?.includes(text)) ?? null;
  const openers: [string, string, (root: HTMLElement) => HTMLElement | null][] = [
    ["«Aggiungi un'icona»", "Testo", (root) => root.querySelector<HTMLElement>(".cm-fub-page-tool[data-tool=icon]")],
    ["«Aggiungi una copertina»", "Testo", byText("copertina")],
    ["l'icona della pagina", NOTE, (root) => root.querySelector<HTMLElement>(".cm-fub-page-icon")],
    ["«…», le opzioni della pagina", "Testo", (root) => root.querySelector<HTMLElement>(".cm-fub-page-more")],
  ];
  it.each(openers)("chiuso il riquadro di %s, il fuoco torna al suo pulsante", (_name, doc, find) => {
    const view = mount(doc);
    const opener = find(header(view));
    expect(opener).not.toBeNull();
    opener!.focus();
    opener!.click();
    const inside = document.activeElement as HTMLElement;
    expect(inside, "il fuoco è entrato nel riquadro").not.toBe(opener);
    press(inside, "Escape");
    expect(document.activeElement).toBe(find(header(view)));
  });
});

describe("chi porta via la pagina con un riquadro della testata aperto", () => {
  const field = () => document.querySelector<HTMLInputElement>(".cm-fub-page-popover input")!;
  const open = (view: EditorView, name: string) =>
    [...header(view).querySelectorAll<HTMLElement>("button")].find((button) => button.textContent === name)!.click();

  it("la copertina scritta a metà ferma e resta; quella di prima no, ed Esc la lascia", async () => {
    const view = mount(NOTE);
    open(view, "Cambia copertina");
    expect(field().value).toBe("img/mare.png");
    expect(fieldsHold()).toBe(false);
    field().value = "img/monte.png";
    expect(await commitFields()).toEqual([{ doc: "La copertina", reason: expect.stringContaining("non è ancora confermato") }]);
    expect(document.activeElement).toBe(field());
    expect(view.state.doc.toString()).toBe(NOTE);
    press(field(), "Escape");
    expect(field()).toBeNull();
    expect(fieldsHold()).toBe(false);
  });
});
