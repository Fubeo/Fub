// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { liveReveal } from "../../../live-reveal";
import { blockIdMarks } from "../block-id";
import { parsedView } from "../test-support";
import { blocksMode } from "./index";

// I Blocchi col valore di serie (`elemento`): il blocco del cursore mostra i
// suoi segni, e spostarlo non deve toccarli.

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(doc: string, anchor: number): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor },
      extensions: [
        history(),
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("elemento")),
        blockIdMarks,
        blocksMode({ page: () => "Nota", notify: vi.fn() }),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  return view;
}

const move = (view: EditorView, key: "ArrowUp" | "ArrowDown") =>
  runScopeHandlers(view, new KeyboardEvent("keydown", { key, ctrlKey: true, shiftKey: true }), "editor");
const shown = (view: EditorView) => [...view.contentDOM.querySelectorAll(".cm-line")].map((line) => line.textContent);

describe("un blocco coi segni a vista si sposta e torna", () => {
  const DOC = "Uno\n\nIl **treno** parte\n\n## Cose *da* fare\n\n- [ ] Tre";
  for (const [name, needle, line] of [
    ["un paragrafo col cursore nel grassetto", "treno", "Il **treno** parte"],
    ["un titolo coi cancelletti", "Cose", "## Cose da fare"],
  ] as const) {
    it(name, () => {
      const at = DOC.indexOf(needle) + 2;
      const view = mount(DOC, at);
      expect(shown(view)).toContain(line);
      expect(move(view, "ArrowDown")).toBe(true);
      expect(view.state.doc.toString()).not.toBe(DOC);
      expect(shown(view), "i segni restano a vista dov'è arrivato").toContain(line);
      expect(move(view, "ArrowUp")).toBe(true);
      expect(view.state.doc.toString()).toBe(DOC);
      expect(view.state.selection.main.head).toBe(at);
      expect(shown(view)).toContain(line);
    });
  }
});
