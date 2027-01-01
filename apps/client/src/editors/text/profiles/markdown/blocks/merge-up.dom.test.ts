// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { defaultKeymap, history, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, runScopeHandlers } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { parsedView } from "../test-support";
import { blocksMode } from "./index";

// Backspace all'inizio di un paragrafo: il testo va in fondo al testo sopra, e
// mai sulla riga che chiude un recinto o fa di un testo un titolo.

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

/// La nota dopo un Backspace dove sta `|`, col cursore al suo posto.
function back(spec: string, times = 1): string {
  const at = spec.lastIndexOf("|");
  const doc = spec.slice(0, at) + spec.slice(at + 1);
  const view = parsedView(new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor: at },
      extensions: [history(), markdown({ base: markdownGrammar }), blocksMode({ page: () => "Nota" }), keymap.of(defaultKeymap)],
    }),
  }));
  views.push(view);
  for (let i = 0; i < times; i++) runScopeHandlers(view, new KeyboardEvent("keydown", { key: "Backspace", keyCode: 8 }), "editor");
  const text = view.state.doc.toString();
  const { head } = view.state.selection.main;
  while (undo(view));
  expect(view.state.doc.toString(), "l'annulla rimette la nota").toBe(doc);
  return `${text.slice(0, head)}|${text.slice(head)}`;
}

describe("Backspace all'inizio di un paragrafo", () => {
  it.each([
    ["Uno\n\n|sotto", "Uno|sotto"],
    ["- voce\n\n|sotto", "- voce|sotto"],
    ["## a ##\n\n|sotto", "## a|sotto ##"],
    ["## a ##\n\n|sotto\nancora", "## a|sotto ##\nancora"],
    ["## a\n\n|sotto", "## a|sotto"],
    ["# C#\n\n|sotto", "# C#|sotto"],
  ])("%j → %j", (spec, wanted) => expect(back(spec)).toBe(wanted));

  it.each([
    "- voce\n  ```\n  x\n  ```\n\n|sotto",
    "> ```\n> x\n> ```\n\n|sotto",
    "> [!note] T\n> ```\n> x\n> ```\n\n|sotto",
    "Titolo\n===\n\n|sotto",
    "```\nx\n```\n\n|sotto",
    "- voce\n  | a |\n  | - |\n  | 1 |\n\n|sotto",
  ])("%j: il testo non va mai sulla riga di chiusura", (spec) => {
    const doc = spec.slice(0, spec.lastIndexOf("|"));
    expect(back(spec)).toBe(`${doc.slice(0, -1)}|sotto`);
    for (const times of [2, 3]) expect(back(spec, times).replace("|", "").split("\n").pop(), `${times} volte`).toBe("sotto");
  });

  it("attaccato sotto un blocco, il cursore va in fondo al suo testo", () => {
    expect(back("```\nxy\n```\n|sotto")).toBe("```\nxy|\n```\nsotto");
    expect(back("Titolo\n===\n|sotto")).toBe("Titolo|\n===\nsotto");
    expect(back("***\n|sotto")).toBe("***|\nsotto");
    expect(back("---\na: 1\n---\n|sotto")).toBe("---\na: 1\n---\n|sotto");
    expect(back("```\nx\n|y\n```")).toBe("```\nx|y\n```");
    expect(back("---\na: 1\n|b: 2\n---\n")).toBe("---\na: 1|b: 2\n---\n");
  });
});
