// @vitest-environment happy-dom
// Il titolo grande della testata: da `title:` del frontmatter quando è un
// testo (UX-413), e nella nota appena nata col nome di serie il primo posto
// dove si scrive (UX-412).
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, undo } from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { liveReveal } from "../../../live-reveal";
import { propertiesDisplay, type PropertiesDisplay } from "../../../properties-display";
import { propertyBlock } from "../properties";
import { blocksMode, type BlocksOptions } from "../blocks/index";
import { pageData } from "../blocks/page";
import { mountReadingHeader, pageData as pageDataOf, renderPageHeader, type PageHost } from "./header";
import { openLifetime } from "../../../../../ui/lifetime";
import { commitFields, fieldsHold } from "../../../../../state/open-fields";
import { propertyTitle, sourceTitle } from "./title-source";
import { markFreshTitle, takeFreshTitle } from "../../../../../state/fresh-title";
import "../../../../../i18n/strings";
import { parsedView } from "../test-support";

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  // Un segno che un caso non ha raccolto non passa al caso dopo.
  takeFreshTitle("Senza titolo.md");
  takeFreshTitle("Nota.md");
});

function mount(doc: string, options: BlocksOptions = {}, display: PropertiesDisplay = "source"): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        propertiesDisplay.of(display),
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        blocksMode({ page: () => "Nota", ...options }),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  return view;
}

const title = (view: EditorView) => view.dom.querySelector<HTMLTextAreaElement>("textarea.cm-fub-page-title")!;
const key = (target: HTMLElement, name: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const block = (doc: string) => propertyBlock(EditorState.create({ doc }));
const noop = () => {};
/// Un ospite che non fa niente: i casi ne cambiano solo ciò che guardano.
const readingHost = (): PageHost => ({
  writing: false,
  writeProperty: noop,
  writePropertyChecked: () => "refused",
  currentProperty: () => undefined,
  renameProperty: () => null,
  featureProperty: noop,
  classes: () => [],
  openProperty: noop,
  addDescription: noop,
  toBody: noop,
  focusText: noop,
  refresh: noop,
  measure: noop,
  more: { open: false, set: noop },
});

describe("il titolo da `title:` (UX-413)", () => {
  it("un testo non vuoto dà il titolo; assente, vuoto o non un testo lascia il nome del file", () => {
    expect(propertyTitle(block("---\ntitle: Ferrante 2021, helmet in Daphnia magna\n---\n"))).toBe("Ferrante 2021, helmet in Daphnia magna");
    expect(propertyTitle(block("---\ntitle: \"2021\"\n---\n"))).toBe("2021");
    expect(propertyTitle(block("---\ntitle: 'Sì: davvero'\n---\n"))).toBe("Sì: davvero");
    expect(propertyTitle(block("---\ntitolo: X\n---\n"))).toBeNull();
    expect(propertyTitle(block("Testo"))).toBeNull();
    expect(propertyTitle(block("---\ntitle:\n---\n"))).toBeNull();
    expect(propertyTitle(block("---\ntitle: \"  \"\n---\n"))).toBeNull();
    expect(propertyTitle(block("---\ntitle: [Uno, Due]\n---\n"))).toBeNull();
    expect(propertyTitle(block("---\ntitle:\n  - Uno\n---\n"))).toBeNull();
    expect(propertyTitle(block("---\ntitle: 2021\n---\n"))).toBeNull();
    expect(propertyTitle(block("---\ntitle: true\n---\n"))).toBeNull();
    expect(propertyTitle(block("---\ntitle: 2021-03-20\n---\n"))).toBeNull();
    expect(propertyTitle(block("---\ntitle: {a: b}\n---\n"))).toBeNull();
  });

  it("un frontmatter che non si legge, o la pagina di una cartella, tengono il nome", () => {
    expect(propertyTitle(block("---\ntitle: Vero\nnon una chiave\n---\n"))).toBeNull();
    expect(propertyTitle(block("---\ntitle: Vero\n---\n"), true)).toBeNull();
    const view = mount("---\ntitle: Vero\n---\nTesto", { folderPage: () => true });
    expect(title(view).value).toBe("Nota");
    expect(pageData(view.state)).toMatchObject({ title: "Nota", titleFrom: "file" });
  });

  it("il titolo grande dice `title:`, e cambiarlo riscrive la voce senza rinominare il file", async () => {
    const rename = vi.fn(async () => null);
    const notify = vi.fn();
    const view = mount("---\ntitle: Ferrante 2021\ntags: a\n---\nTesto", { rename, notify });
    const field = title(view);
    expect(field.value).toBe("Ferrante 2021");
    expect(field.dataset.titleFrom).toBe("property");
    expect(field.title).toContain("title");
    field.focus();
    field.value = "Ferrante 2021, helmet";
    key(field, "Enter");
    await settle();
    expect(rename).not.toHaveBeenCalled();
    expect(view.state.doc.toString()).toBe("---\ntitle: Ferrante 2021, helmet\ntags: a\n---\nTesto");
    expect(title(view).value).toBe("Ferrante 2021, helmet");
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("Nota.md"), "info");
    // Il cursore scende nel testo, come dopo una rinomina.
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("Testo");
    // Un passo d'annullamento.
    undo(view);
    expect(view.state.doc.toString()).toBe("---\ntitle: Ferrante 2021\ntags: a\n---\nTesto");
  });

  it("l'H1 che dice `title:` si ripiega, e cambia col titolo nello stesso passo", () => {
    const view = mount("---\ntitle: Daphnia\n---\n# Daphnia\n\nTesto", { rename: async () => null });
    // L'H1 non si vede: dopo il frontmatter viene subito il testo.
    expect(view.dom.querySelector(".cm-content")?.textContent).toMatch(/---Testo$/);
    const field = title(view);
    field.value = "Daphnia magna";
    key(field, "Enter");
    expect(view.state.doc.toString()).toBe("---\ntitle: Daphnia magna\n---\n# Daphnia magna\n\nTesto");
    undo(view);
    expect(view.state.doc.toString()).toBe("---\ntitle: Daphnia\n---\n# Daphnia\n\nTesto");
  });

  it("un `title:` cambiato intanto non si sovrascrive: il titolo torna e lo dice", () => {
    const notify = vi.fn();
    const writeTitle = vi.fn(() => "conflict" as const);
    const state = EditorState.create({ doc: "---\ntitle: Uno\n---\nTesto" });
    const data = pageDataOf(state, { page: () => "Nota" }, "visible");
    expect(data.titleStamp).not.toBeNull();
    const root = renderPageHeader(data, { ...readingHost(), writing: true, writeTitle, notify }, openLifetime());
    document.body.append(root);
    const field = root.querySelector<HTMLTextAreaElement>("textarea.cm-fub-page-title")!;
    field.value = "Mio";
    key(field, "Enter");
    expect(writeTitle).toHaveBeenCalledWith("Mio", data.titleStamp);
    expect(field.value).toBe("Uno");
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("cambiato"), "guasto");
  });

  it("un `title:` con commento non si riscrive dal titolo: il testo resta, il titolo torna e avvisa una volta", () => {
    const doc = "---\ntitle: Uno # mio\n---\nTesto";
    const notify = vi.fn();
    const view = mount(doc, { notify });
    const field = title(view);
    expect(field.value).toBe("Uno");
    field.focus();
    field.value = "Mio";
    key(field, "Enter");
    expect(view.state.doc.toString()).toBe(doc);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      "Il titolo non si può riscrivere da qui: correggilo nella voce title delle proprietà.",
      "guasto",
    );
    expect(title(view).value).toBe("Uno");
  });

  it("rifiutato da Invio, le proprietà restano aperte sulla voce da correggere", () => {
    const view = mount("---\ntitle: Uno # mio\n---\nTesto", { notify: vi.fn() }, "visible");
    const field = title(view);
    field.focus();
    field.value = "Mio";
    key(field, "Enter");
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("title: Uno # mio");
  });

  it("rifiutato mentre si chiude, il testo battuto passa al campo ridisegnato", async () => {
    const view = mount("---\ntitle: Uno # mio\n---\nTesto", { notify: vi.fn() }, "visible");
    const field = title(view);
    field.focus();
    field.value = "Mio";
    expect(await commitFields()).toHaveLength(1);
    expect(title(view).value).toBe("Mio");
    expect(fieldsHold()).toBe(true);
  });

  it("un rifiuto senza ridisegno della testata rimette il titolo di prima e avvisa una volta", () => {
    const notify = vi.fn();
    const writeTitle = vi.fn(() => "refused" as const);
    const state = EditorState.create({ doc: "---\ntitle: Uno\n---\nTesto" });
    const data = pageDataOf(state, { page: () => "Nota" }, "visible");
    const life = openLifetime();
    try {
      const root = renderPageHeader(data, { ...readingHost(), writing: true, writeTitle, notify }, life);
      document.body.append(root);
      const field = root.querySelector<HTMLTextAreaElement>("textarea.cm-fub-page-title")!;
      field.value = "Mio";
      key(field, "Enter");
      expect(writeTitle).toHaveBeenCalledWith("Mio", data.titleStamp);
      expect(field.value).toBe("Uno");
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledWith(
        "Il titolo non si può riscrivere da qui: correggilo nella voce title delle proprietà.",
        "guasto",
      );
    } finally {
      life.close();
    }
  });

  it("con `keep` il rifiuto torna la frase nuova senza avvisare; un conflitto a testata ridisegnata avvisa comunque", async () => {
    const state = EditorState.create({ doc: "---\ntitle: Uno\n---\nTesto" });
    const data = pageDataOf(state, { page: () => "Nota" }, "visible");
    const notifyKeep = vi.fn();
    const lifeKeep = openLifetime();
    try {
      const root = renderPageHeader(data, { ...readingHost(), writing: true, writeTitle: () => "refused", notify: notifyKeep }, lifeKeep);
      document.body.append(root);
      const field = root.querySelector<HTMLTextAreaElement>("textarea.cm-fub-page-title")!;
      field.value = "Mio";
      expect(await commitFields()).toEqual([{
        doc: "Nota",
        reason: expect.stringContaining("correggilo nella voce title delle proprietà"),
      }]);
      expect(notifyKeep).not.toHaveBeenCalled();
      expect(field.value).toBe("Mio");
    } finally {
      lifeKeep.close();
    }

    const notifyConflict = vi.fn();
    const lifeConflict = openLifetime();
    try {
      const root = renderPageHeader(data, {
        ...readingHost(),
        writing: true,
        writeTitle: () => {
          lifeConflict.close();
          return "conflict";
        },
        notify: notifyConflict,
      }, lifeConflict);
      document.body.append(root);
      const field = root.querySelector<HTMLTextAreaElement>("textarea.cm-fub-page-title")!;
      field.value = "Mio";
      key(field, "Enter");
      expect(notifyConflict).toHaveBeenCalledTimes(1);
      expect(notifyConflict).toHaveBeenCalledWith(expect.stringContaining("cambiato"), "guasto");
    } finally {
      lifeConflict.close();
    }
  });

  it("senza `title:` (o vuoto, o un numero) il titolo è il nome del file, e cambiarlo rinomina", async () => {
    for (const doc of ["Testo", "---\ntitle:\n---\nTesto", "---\ntitle: 42\n---\nTesto"]) {
      const rename = vi.fn(async () => null);
      const view = mount(doc, { rename });
      const field = title(view);
      expect(field.value).toBe("Nota");
      expect(field.dataset.titleFrom).toBe("file");
      field.value = "Altra";
      key(field, "Enter");
      await settle();
      expect(rename).toHaveBeenCalledWith("Altra");
      expect(view.state.doc.toString()).toBe(doc);
    }
  });

  it("in Lettura il titolo è lo stesso", () => {
    const reading = document.createElement("div");
    document.body.append(reading);
    const state = EditorState.create({ doc: "---\ntitle: Ferrante 2021\n---\nTesto", extensions: [propertiesDisplay.of("visible")] });
    const unmount = mountReadingHeader(reading, state, { page: () => "Esportazione Notion 5a3f" }, "visible", { open: false, set() {} });
    expect(reading.querySelector(".cm-fub-page-title")?.textContent).toBe("Ferrante 2021");
    unmount();
  });
});

describe("la nota appena nata si nomina dal titolo (UX-412)", () => {
  const fresh = (rename = vi.fn(async () => null)) => {
    markFreshTitle("Senza titolo.md");
    const view = mount("", { page: () => "Senza titolo", rename, document: () => ({ documentId: "Senza titolo.md", vault: undefined }) });
    return { view, rename };
  };
  const focusText = async (view: EditorView) => {
    view.focus();
    await settle();
  };

  it("il fuoco va nel titolo col nome scelto; scrivere e Invio rinominano e portano al testo", async () => {
    const { view, rename } = fresh();
    await focusText(view);
    const field = title(view);
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, "Senza titolo".length]);
    field.value = "Home di Marco";
    key(field, "Enter");
    await settle();
    expect(rename).toHaveBeenCalledTimes(1);
    expect(rename).toHaveBeenCalledWith("Home di Marco");
    expect(view.hasFocus).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });

  it("segnata col testo già a fuoco, il cursore va nel titolo e un altro fuoco non lo riprende", async () => {
    const rename = vi.fn(async () => null);
    const view = mount("", { page: () => "Senza titolo", rename, document: () => ({ documentId: "Senza titolo.md", vault: undefined }) });
    // Il riquadro e chi ha creato la nota danno il fuoco al testo, poi il segno.
    await focusText(view);
    view.focus();
    expect(document.activeElement).toBe(view.contentDOM);
    markFreshTitle("Senza titolo.md");
    await settle();
    expect(document.activeElement).toBe(title(view));
    // Un segno di un'altra nota non tocca questa.
    key(title(view), "Escape");
    await settle();
    markFreshTitle("Altra.md");
    await settle();
    expect(document.activeElement).toBe(view.contentDOM);
    takeFreshTitle("Altra.md");
  });

  it("Tab, come Invio, rinomina e porta al testo", async () => {
    const { view, rename } = fresh();
    await focusText(view);
    const field = title(view);
    field.value = "Home di Marco";
    expect(key(field, "Tab").defaultPrevented).toBe(true);
    await settle();
    expect(rename).toHaveBeenCalledWith("Home di Marco");
    expect(view.hasFocus).toBe(true);
  });

  it("Esc lascia il nome di serie e porta al testo", async () => {
    const { view, rename } = fresh();
    await focusText(view);
    const field = title(view);
    field.value = "Home";
    key(field, "Escape");
    await settle();
    expect(field.value).toBe("Senza titolo");
    expect(rename).not.toHaveBeenCalled();
    expect(view.hasFocus).toBe(true);
  });

  it("vale una volta: tornare al testo non riporta il cursore nel titolo", async () => {
    const { view } = fresh();
    await focusText(view);
    key(title(view), "Escape");
    await settle();
    view.contentDOM.blur();
    await focusText(view);
    expect(view.hasFocus).toBe(true);
    expect(document.activeElement).not.toBe(title(view));
  });

  // Nel titolo di una nota che c'era già Tab non rinomina: segue l'ordine dei
  // controlli. Qui il titolo è l'ultima voce della testata, e dopo viene il
  // testo (`tab-exit.ts`, `textLeadIn`).
  it("una nota che c'era già non porta mai il cursore nel titolo, e lì Tab resta il giro dei controlli", async () => {
    const rename = vi.fn(async () => null);
    const view = mount("Testo", { rename, document: () => ({ documentId: "Nota.md", vault: undefined }) });
    await focusText(view);
    expect(view.hasFocus).toBe(true);
    expect(document.activeElement).not.toBe(title(view));
    const field = title(view);
    field.focus();
    key(field, "Tab");
    expect(view.hasFocus, "dopo l'ultima voce della testata viene il testo").toBe(true);
    expect(rename).not.toHaveBeenCalled();
  });
});

describe("un nome di file con spazi ai bordi", () => {
  it("uscire senza scrivere o togliere solo gli spazi ai bordi non rinomina; un nome diverso sì", async () => {
    const rename = vi.fn(async () => null);
    const view = mount("Testo", { page: () => " Appunti ", rename });
    const field = title(view);
    expect(field.value).toBe(" Appunti ");
    expect(fieldsHold()).toBe(false);
    field.focus();
    expect(document.activeElement).toBe(field);
    field.blur();
    await settle();
    expect(rename).not.toHaveBeenCalled();
    expect(field.value).toBe(" Appunti ");
    field.focus();
    field.value = "Appunti";
    expect(fieldsHold()).toBe(false);
    key(field, "Enter");
    await settle();
    expect(rename).not.toHaveBeenCalled();
    expect(field.value).toBe(" Appunti ");
    field.focus();
    field.value = "Altro";
    expect(fieldsHold()).toBe(true);
    key(field, "Enter");
    await settle();
    expect(rename).toHaveBeenCalledTimes(1);
    expect(rename).toHaveBeenCalledWith("Altro");
  });
});

describe("il titolo di un testo senza editor", () => {
  it("lo legge come la testata: BOM, spazi in coda, virgolette, e niente da un divisore", () => {
    expect(sourceTitle("\ufeff---\ntitle: Uno\n---\n")).toBe("Uno");
    expect(sourceTitle("---  \ntitle: \"D'\\\"a\\\"\"\n...\nCorpo")).toBe("D'\"a\"");
    expect(sourceTitle("---\ntitle: 2026\n---\n")).toBeNull();
    expect(sourceTitle("---\nsolo testo\n\n---\n")).toBeNull();
    expect(sourceTitle("---\ntitle: Uno\n---\n", true)).toBeNull();
  });
});
