// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState, StateEffect } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { declareClipboard } from "../../../../../platform/clipboard";
import { deleteFootnoteAt, MARKDOWN_ACTIONS } from "../actions";
import { removeColumnAt } from "../callout";
import { deleteCopied } from "../comments/copy";
import { mountMarkdownSurface, type MarkdownSurface } from "../surface";
import { parsedView } from "../test-support";

// Coi blocchi scelti la selezione sotto copre anche il testo di nessuno che
// hanno in mezzo. Tutto ciò che cancella, copia o taglia, dai tasti e dal
// menu, guarda i blocchi e non lei: si prova sulla nota montata per intero.

const NOTE = "- a\n  - b\n\n  Paragrafo\n\n  - c\n\nDopo";
const GONE = "- a\n\n  Paragrafo\n\nDopo";
const PIECES = "  - b\n  - c";

const mounted: { ed: MarkdownSurface; parent: HTMLElement }[] = [];
afterEach(() => {
  for (const { ed, parent } of mounted.splice(0)) {
    ed.destroy();
    parent.remove();
  }
});

/// La nota in Scrittura coi blocchi da `first` a `last` scelti dalla tastiera.
function chosen(doc = NOTE, first = "- b", down = 1): { ed: MarkdownSurface; view: EditorView } {
  const parent = document.createElement("div");
  document.body.append(parent);
  const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "Nota.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenPath: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  mounted.push({ ed, parent });
  ed.setMode("live_preview");
  ed.buffer.setDoc(doc);
  const view = EditorView.findFromDOM(parent)!;
  parsedView(view);
  view.dispatch({ selection: { anchor: doc.indexOf(first) + 3 } });
  press(view, "Escape");
  for (let i = 0; i < down; i++) press(view, "ArrowDown", { shiftKey: true });
  expect(view.dom.classList.contains("cm-fub-blocks-selecting")).toBe(true);
  return { ed, view };
}

const press = (view: EditorView, key: string, mods: KeyboardEventInit = {}) =>
  runScopeHandlers(view, new KeyboardEvent("keydown", { key, ...mods }), "editor");

describe("cancellare coi blocchi scelti", () => {
  it.each([
    ["Canc", "Delete", {}],
    ["Ctrl+Backspace", "Backspace", { ctrlKey: true }],
    ["Ctrl+Canc", "Delete", { ctrlKey: true }],
    ["Maiusc+Backspace", "Backspace", { shiftKey: true }],
    ["Ctrl+Maiusc+K", "K", { ctrlKey: true, shiftKey: true, keyCode: 75 }],
  ] as const)("%s toglie i blocchi e lascia il testo in mezzo", (_name, key, mods) => {
    const { view } = chosen();
    expect(press(view, key, mods)).toBe(true);
    expect(view.state.sliceDoc()).toBe(GONE);
    press(view, "z", { ctrlKey: true });
    expect(view.state.sliceDoc()).toBe(NOTE);
  });

  it("anche dalla tastiera di un telefono, che cancella senza tasti", () => {
    const { view } = chosen();
    view.dispatch(view.state.replaceSelection(""), { userEvent: "delete.selection" });
    expect(view.state.sliceDoc()).toBe(GONE);
  });

  it("una cancellazione che viene da altrove resta quella che è", () => {
    const { view } = chosen();
    const to = view.state.doc.length;
    view.dispatch({ changes: { from: to - 4, to }, userEvent: "delete.block" });
    expect(view.state.sliceDoc()).toBe(NOTE.slice(0, -4));
  });

  it("un comando che al posto del blocco lascia del testo lo lascia", () => {
    const columns = "> [!columns]\n> > [!column]\n> > Testo A\n>\n> > [!column]\n> > Testo B";
    const { view } = chosen(`Uno\n\n${columns}\n\nDue`, "> [!columns]", 0);
    view.dispatch(removeColumnAt(view.state, view.state.sliceDoc().indexOf("Testo A"))!);
    expect(view.state.sliceDoc()).toBe("Uno\n\nTesto B\n\nDue");
  });

  it("un comando che toglie anche altro lo toglie tutto", () => {
    const doc = "Testo[^1] qui\n\n[^1]: nota\n[^2]: due\n\nAltro[^2]";
    const { view } = chosen(doc, "[^1]:", 0);
    deleteFootnoteAt(doc.indexOf("[^1]:") + 1)({ state: view.state, dispatch: (tr) => view.dispatch(tr) });
    expect(view.state.sliceDoc()).toBe("Testo qui\n\n[^2]: due\n\nAltro[^2]");
  });

  it.each(["callout", "details", "columns"])("%s attorno ai blocchi scelti prende il testo in mezzo una volta sola", (name) => {
    const { view } = chosen();
    MARKDOWN_ACTIONS.get(`markdown.${name}`)!.run!({ state: view.state, dispatch: (tr) => view.dispatch(tr) });
    expect(view.state.sliceDoc()).not.toBe(NOTE);
    for (const word of [/\bb\b/g, /Paragrafo/g, /\bc\b/g]) expect(view.state.sliceDoc().match(word)).toHaveLength(1);
  });

  it("i blocchi scelti tolti in più tratti sono sempre la loro eliminazione", () => {
    const { view } = chosen();
    const parts = ["  - b", "  - c"].map((text) => ({ from: NOTE.indexOf(text), to: NOTE.indexOf(text) + text.length }));
    view.dispatch({ changes: parts, userEvent: "delete.selection" });
    expect(view.state.sliceDoc()).toBe(GONE);
  });
});

describe("il solo blocco sotto le proprietà", () => {
  const HEAD = "---\na: 1\n---\n";
  it.each([
    ["dopo una riga vuota", "\nUno", ""],
    ["con un indirizzo", "\nUno ^k", ""],
    ["con l'a capo in fondo", "\nUno\n", ""],
    ["attaccato", "Uno", ""],
    ["più vicino a loro che al blocco dopo", "\nUno\n\n\nDue", "\n\nDue"],
  ])("%s se ne va con ogni gesto", (_name, body, rest) => {
    const gestures: [string, (view: EditorView) => unknown][] = [
      ["Canc", (view) => press(view, "Delete")],
      ["Ctrl+Maiusc+K", (view) => press(view, "K", { ctrlKey: true, shiftKey: true, keyCode: 75 })],
      ["Ctrl+X", (view) => expect(clip(view, "cut").text).toContain("Uno")],
    ];
    for (const [name, gesture] of gestures) {
      const { view } = chosen(HEAD + body, "Uno", 0);
      gesture(view);
      expect(view.state.sliceDoc(), name).toBe(HEAD + rest);
      press(view, "z", { ctrlKey: true });
      expect(view.state.sliceDoc(), name).toBe(HEAD + body);
    }
  });
});

function clip(view: EditorView, type: "copy" | "cut") {
  const data = new DataTransfer();
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: data });
  view.contentDOM.dispatchEvent(event);
  return { text: data.getData("text/plain"), html: data.getData("text/html") };
}

describe("copiare e tagliare coi blocchi scelti", () => {
  it("dai tasti il testo e l'HTML dicono le stesse cose", () => {
    for (const type of ["copy", "cut"] as const) {
      const { view } = chosen();
      const { text, html } = clip(view, type);
      expect(text, type).toBe(PIECES);
      expect(html, type).toContain("c");
      expect(html, type).not.toContain("Paragrafo");
      expect(view.state.sliceDoc(), type).toBe(type === "cut" ? GONE : NOTE);
    }
  });

  it("un taglio che la nota rifiuta non mette niente negli appunti", () => {
    const { view } = chosen();
    view.dispatch({ effects: StateEffect.appendConfig.of(EditorState.changeFilter.of(() => false)) });
    expect(clip(view, "cut")).toEqual({ text: "", html: "" });
    expect(view.state.sliceDoc()).toBe(NOTE);
    expect(deleteCopied(view.state)(view)).toBe(false);
  });

  it("dal menu «Copia», «Taglia» e «Copia come» prendono lo stesso testo dei tasti", async () => {
    const written: { text: string; html: string }[] = [];
    const undeclare = declareClipboard(async (text) => { written.push({ text, html: "" }); }, {
      read: async () => [],
      write: async (content) => {
        const read = async (type: string) => (await content[type]!).text();
        written.push({ text: await read("text/plain"), html: await read("text/html") });
      },
      supports: () => true,
    });
    try {
      const { ed, view } = chosen();
      const menu = ed.contextMenu!(null)!.clipboard!;
      menu.run("copy");
      await vi.waitFor(() => expect(written).toHaveLength(1));
      menu.copyAs!.find((item) => item.id === "markdown.copy.markdown")!.run!();
      await vi.waitFor(() => expect(written).toHaveLength(2));
      menu.run("cut");
      await vi.waitFor(() => expect(view.state.sliceDoc()).toBe(GONE));
      expect(written.map((each) => each.text)).toEqual([PIECES, PIECES, PIECES]);
      for (const { html } of written) expect(html).not.toContain("Paragrafo");
    } finally {
      undeclare();
    }
  });
});
