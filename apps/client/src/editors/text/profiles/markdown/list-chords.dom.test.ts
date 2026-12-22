// @vitest-environment happy-dom
//
// Gli elenchi di una nota coi tasti come li manda il browser: sulla tastiera
// italiana Ctrl+Maiusc+7 scrive «/», e CodeMirror ha di suo un Ctrl+/ (il
// commento). La scorciatoia dichiarata da Fub vince su quella della libreria.
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { mountMarkdownSurface } from "./surface";

const mounted: (() => void)[] = [];
afterEach(() => {
  while (mounted.length > 0) mounted.pop()!();
});

function mount(text: string, mode: "source" | "live_preview"): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  const surface = mountMarkdownSurface({ paneId: "riquadro", documentId: "Nota.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenPath: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  mounted.push(() => { surface.destroy(); parent.remove(); });
  surface.setMode(mode);
  const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>(".cm-editor")!)!;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: text.length } });
  return view;
}

/// Ctrl e un tasto della fila delle cifre o di «/», com'è scritto dalla tastiera.
function press(view: EditorView, key: string, code: string, keyCode: number, shiftKey = true): void {
  const event = new KeyboardEvent("keydown", { key, code, ctrlKey: true, shiftKey, bubbles: true, cancelable: true });
  Object.defineProperty(event, "keyCode", { value: keyCode });
  view.contentDOM.dispatchEvent(event);
}

describe.each(["source", "live_preview"] as const)("gli elenchi coi tasti veri (%s)", (mode) => {
  it.each([
    ["americana", "&", "*"],
    ["italiana", "/", "("],
  ])("tastiera %s: Ctrl+Maiusc+7 numera, Ctrl+Maiusc+8 mette il punto, e tolgono", (_name, seven, eight) => {
    const view = mount("prova", mode);
    press(view, seven, "Digit7", 55);
    expect(view.state.doc.toString()).toBe("1. prova");
    press(view, seven, "Digit7", 55);
    expect(view.state.doc.toString()).toBe("prova");
    press(view, eight, "Digit8", 56);
    expect(view.state.doc.toString()).toBe("- prova");
    press(view, eight, "Digit8", 56);
    expect(view.state.doc.toString()).toBe("prova");
  });

  it("Ctrl+/ americano resta il commento", () => {
    const view = mount("prova", mode);
    press(view, "/", "Slash", 191, false);
    expect(view.state.doc.toString()).toBe("<!-- prova -->");
  });

  it("dentro il codice non numera, come con l'americana", () => {
    const text = "```\nprova";
    const view = mount(text, mode);
    press(view, "&", "Digit7", 55);
    expect(view.state.doc.toString()).toBe(text);
    press(view, "/", "Digit7", 55);
    expect(view.state.doc.toString()).not.toContain("1. ");
  });
});
