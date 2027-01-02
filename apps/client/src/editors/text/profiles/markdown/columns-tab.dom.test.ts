// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { createTextEngine, type TextEngine } from "../../engine";
import { createMarkdownProfile } from "./profile";
import { parsedView } from "./test-support";

// Tab e Maiusc+Tab nelle colonne (UX-611), con il profilo vero della nota:
// Scrittura e Sorgente hanno la stessa mappa dei tasti.

const NOTE = "> [!columns]\n> > [!column]\n> > Uno\n> > - voce\n>\n> > [!column]\n> > Due\n>\n> > [!column]\n> > Tre\n\nDopo";

const engines: TextEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
  document.body.replaceChildren();
});

function mount(doc: string, cursor: number, live = true) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const profile = createMarkdownProfile({
    callbacks: { openWikilink() {}, searchTag() {} },
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  profile.setLivePreview(live);
  const engine = createTextEngine(parent, { onChange() {}, onSelectionChange() {}, extensions: () => profile.extensions() });
  engines.push(engine);
  engine.setDoc(doc);
  const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>(".cm-editor")!)!;
  view.dispatch({ selection: { anchor: cursor } });
  parsedView(view);
  const press = (key: string, shiftKey = false) => runScopeHandlers(view, new KeyboardEvent("keydown", { key, shiftKey }), "editor");
  return { view, press, head: () => view.state.selection.main.head };
}

const endOf = (word: string) => NOTE.indexOf(word) + word.length;

describe("Tab nelle colonne", () => {
  for (const live of [true, false]) {
    it(`Tab va in fondo alla colonna dopo, Maiusc+Tab a quella prima (${live ? "Scrittura" : "Sorgente"})`, () => {
      const { view, press, head } = mount(NOTE, NOTE.indexOf("Uno") + 1, live);
      expect(press("Tab")).toBe(true);
      expect(head()).toBe(endOf("Due"));
      expect(press("Tab")).toBe(true);
      expect(head()).toBe(endOf("Tre"));
      expect(press("Tab", true)).toBe(true);
      expect(head()).toBe(endOf("Due"));
      expect(press("Tab", true)).toBe(true);
      // In fondo alla prima colonna: dopo la sua ultima riga, la voce.
      expect(head()).toBe(endOf("- voce"));
      // Il testo non è cambiato: si è solo spostato il cursore.
      expect(view.state.doc.toString()).toBe(NOTE);
    });
  }

  it("in una citazione, anche nell'ultima colonna, Tab non sposta la riga", () => {
    for (const doc of ["> Tre", "> > Tre", "> Due\n> Tre", NOTE.slice(0, endOf("Tre"))]) {
      const { view, press } = mount(doc, doc.length);
      expect(press("Tab")).toBe(true);
      expect(press("Tab")).toBe(true);
      expect(view.state.doc.toString()).toBe(doc);
    }
    const list = mount("> - Tre", 7);
    list.press("Tab");
    expect(list.view.state.doc.toString()).toBe(">   - Tre");
  });

  it("una selezione con una citazione e una riga vuota o di testo non si sposta", () => {
    for (const doc of ["> Uno\n\n> Due", "> Uno\n\n", NOTE]) {
      const { view, press } = mount(doc, 0);
      view.dispatch({ selection: { anchor: 0, head: doc.length } });
      expect(press("Tab")).toBe(true);
      expect(press("Tab")).toBe(true);
      expect(view.state.doc.toString().split("\n").filter((line) => /^\s+>/.test(line))).toEqual([]);
    }
  });

  it("nell'ultima colonna Tab fa quello che fa fuori dalle colonne", () => {
    const outside = mount("> Tre", 5);
    outside.press("Tab");
    const expected = outside.view.state.doc.toString();
    const { view, press } = mount(NOTE, endOf("Tre"));
    press("Tab");
    expect(view.state.doc.sliceString(NOTE.indexOf("> > Tre"), view.state.doc.toString().indexOf("\n\nDopo"))).toBe(`> ${expected}`);
  });

  it("su una voce d'elenco dentro una colonna Tab rientra la voce", () => {
    const { view, press, head } = mount(NOTE, endOf("- voce"));
    press("Tab");
    expect(view.state.doc.toString()).toContain("> >   - voce");
    expect(head()).toBeLessThan(NOTE.indexOf("Due"));
    press("Tab", true);
    expect(view.state.doc.toString()).toBe(NOTE);
  });

  it("una colonna senza righe di testo ne riceve una, col cursore lì", () => {
    const doc = "> [!columns]\n> > [!column]\n> > Uno\n>\n> > [!column]\n\nDopo";
    const { view, press, head } = mount(doc, doc.indexOf("Uno"));
    press("Tab");
    expect(view.state.doc.toString()).toBe("> [!columns]\n> > [!column]\n> > Uno\n>\n> > [!column]\n> > \n\nDopo");
    expect(head()).toBe(view.state.doc.toString().indexOf("\n\nDopo"));
  });

  it("fuori dalle colonne Tab non cambia", () => {
    const { view, press } = mount("testo\n\n" + NOTE, 2);
    press("Tab");
    // Il rientro di sempre, e il cursore resta sulla riga.
    expect(view.state.doc.toString()).toMatch(/^\s+testo\n\n> \[!columns\]/);
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(1);
  });
});
