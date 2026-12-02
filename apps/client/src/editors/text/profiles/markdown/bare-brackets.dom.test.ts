// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import { createTextEngine, type TextEngine } from "../../engine";
import { createMarkdownProfile } from "./profile";
import { parsedView } from "./test-support";

// Le parentesi quadre senza collegamento (UX-612) nell'editor vero, col
// profilo della nota: in Scrittura e in Sorgente `[quadre]` resta testo, e
// solo un collegamento vero ha il colore e la sottolineatura del link.

const engines: TextEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
  document.body.replaceChildren();
});

function mount(doc: string, live: boolean): EditorView {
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
  // Il cursore in fondo, lontano dalla riga: in Scrittura i segni si nascondono.
  view.dispatch({ selection: { anchor: doc.length } });
  parsedView(view);
  return view;
}

/// Il testo che nella vista porta il segno del collegamento.
const linked = (view: EditorView) => [...view.contentDOM.querySelectorAll(".fub-syn-link, .cm-fub-link")].map((node) => node.textContent);

describe("parentesi quadre senza collegamento, nella vista", () => {
  for (const live of [true, false]) {
    it(`«[quadre]» non ha lo stile del link, «[link](x)» sì (${live ? "Scrittura" : "Sorgente"})`, () => {
      const view = mount("(parentesi) [quadre] {graffe} e [link](https://esempio.it)\n\n- [ ] da fare\n\nfine", live);
      const found = linked(view).join("|");
      expect(found).not.toContain("quadre");
      expect(found).not.toContain(" ]");
      expect(found).toContain("link");
    });
  }
});
