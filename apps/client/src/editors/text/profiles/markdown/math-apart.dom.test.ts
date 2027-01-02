// @vitest-environment happy-dom
//
// Il testo scritto a filo di un blocco di formula non lo rompe.
import { history, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { parsedView } from "./test-support";

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

/// Scrive `typed` dove nel testo c'è `|`; il risultato ha `|` al cursore.
function write(marked: string, typed: string): { view: EditorView; after: string } {
  const anchor = marked.indexOf("|");
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: marked.replace("|", ""),
      selection: { anchor },
      extensions: [history(), markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} })],
    }),
  });
  parsedView(view);
  views.push(view);
  for (const letter of typed) {
    const { head } = view.state.selection.main;
    view.dispatch({ changes: { from: head, insert: letter }, selection: { anchor: head + 1 }, userEvent: "input.type" });
  }
  const { head } = view.state.selection.main;
  const doc = view.state.doc.toString();
  return { view, after: `${doc.slice(0, head)}|${doc.slice(head)}` };
}

describe("scrivere accanto a un blocco di formula", () => {
  it.each([
    ["sotto", "$$\nx\n$$\n|\nCoda.", "ab", "$$\nx\n$$\n\nab|\nCoda."],
    ["sopra", "Testa.\n\n|\n$$\nx\n$$", "ab", "Testa.\n\nab|\n\n$$\nx\n$$"],
    ["fra due", "$$\nx\n$$\n|\n$$\ny\n$$", "a", "$$\nx\n$$\n\na|\n\n$$\ny\n$$"],
    ["l'id del blocco resta a filo", "$$\nx\n$$\n|", "^eq", "$$\nx\n$$\n^eq|"],
    ["su una riga sola si disegna comunque", "$$x$$\n|", "a", "$$x$$\na|"],
    ["già staccato", "$$\nx\n$$\n\n|", "a", "$$\nx\n$$\n\na|"],
    ["accanto al codice", "```\n$$\n```\n|", "a", "```\n$$\n```\na|"],
  ])("%s", (_name, before, typed, after) => {
    expect(write(before, typed).after).toBe(after);
  });

  it("un Annulla toglie anche la riga vuota", () => {
    const { view } = write("$$\nx\n$$\n|", "a");
    undo(view);
    expect(view.state.doc.toString()).toBe("$$\nx\n$$\n");
  });
});
