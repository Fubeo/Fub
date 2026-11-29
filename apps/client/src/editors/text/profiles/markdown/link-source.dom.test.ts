// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { completionStatus } from "@codemirror/autocomplete";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection } from "@codemirror/state";
import { EditorView, keymap, runScopeHandlers } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { markdownKeymap } from "./commands";
import { markdownCompletions } from "./completions";
import { markdownGrammar } from "./grammar";

// Ctrl K in Sorgente (UX-1805): il wikilink va al cursore o attorno alla
// selezione, mai altrove; sul `[[]]` vuoto si apre subito la scelta della nota.

function editor(doc: string, from: number, to = from) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {},
    onSelectionChange() {},
    extensions: () => [
      markdown({ base: markdownGrammar }),
      markdownCompletions({ searchNotes: async () => ["Zeta"], listTags: async () => [] }),
      keymap.of(markdownKeymap),
    ],
  });
  const view = EditorView.findFromDOM(parent)!;
  view.dispatch({ changes: { from: 0, insert: doc }, selection: EditorSelection.range(from, to) });
  return { engine, view };
}

const pressK = (view: EditorView) => runScopeHandlers(view, new KeyboardEvent("keydown", { key: "k", ctrlKey: true }), "editor");

describe("Ctrl K in Sorgente", () => {
  it("col cursore a metà nota il link nasce lì, non in cima, e si apre la scelta della nota", () => {
    const doc = "# Titolo\n\nPrima riga.\n\n";
    const { engine, view } = editor(doc, doc.length);
    try {
      expect(pressK(view)).toBe(true);
      expect(engine.getDoc()).toBe(`${doc}[[]]`);
      expect(view.state.selection.main.head).toBe(doc.length + 2);
      expect(completionStatus(view.state)).not.toBeNull();
    } finally {
      engine.destroy();
    }
  });

  it("una selezione diventa il testo del link, senza la scelta della nota", () => {
    const { engine, view } = editor("vedi la nota Zeta oggi", 13, 17);
    try {
      expect(pressK(view)).toBe(true);
      expect(engine.getDoc()).toBe("vedi la nota [[Zeta]] oggi");
      expect(completionStatus(view.state)).toBeNull();
    } finally {
      engine.destroy();
    }
  });

  it("un secondo Ctrl K sul link vuoto lo toglie", () => {
    const { engine, view } = editor("a ", 2);
    try {
      pressK(view);
      pressK(view);
      expect(engine.getDoc()).toBe("a ");
    } finally {
      engine.destroy();
    }
  });
});
