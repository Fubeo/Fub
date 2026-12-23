// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, redo, undo } from "@codemirror/commands";
import { EditorSelection, EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { parsedView } from "./test-support";

// Tolti insieme più blocchi disegnati dalla vista (tabelle, formule,
// diagrammi), un Annulla rimette il testo: il disegno di un blocco che non c'è
// più non deve restare in un posto fuori dalla nota.

const views: EditorView[] = [];
const faults: unknown[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  expect(faults.splice(0)).toEqual([]);
});
function mount(doc: string, policy: RevealPolicy, breaks: string): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: doc.split("\n").join(breaks),
      extensions: [
        EditorState.lineSeparator.of(breaks), EditorView.exceptionSink.of((fault) => faults.push(fault)),
        history(), markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} }), Prec.highest(liveReveal.of(policy)),
      ],
    }),
  });
  views.push(view);
  return parsedView(view);
}
const TABLE = "| a | b |\n| - | - |\n| 1 | 2 |";
const NOTES: readonly [string, string][] = [
  ["due tabelle", `uno\n\n${TABLE}\n\ndue\n\n${TABLE}`],
  ["due tabelle e del testo", `uno\n\n${TABLE}\n\n${TABLE}\n\nfine`],
  ["una formula in fondo", "uno\n\n$$\nx\n$$"],
  ["tutto", `${TABLE}\n\n$$\nx\n$$\n\n\`\`\`mermaid\ngraph LR\n\`\`\`\n\n---\n\n${TABLE}`],
];

describe.each<RevealPolicy>(["mai", "elemento"])("con %s", (policy) => {
  it.each(NOTES.flatMap(([name, doc]) => [[name, "\n", doc], [name, "\r\n", doc]] as const))("%s (%j): ogni taglio si annulla e si ripete", (_name, breaks, doc) => {
    // I bordi delle righe: dove una scelta comincia e finisce davvero.
    const edges = [...doc.matchAll(/^|$/gm)].map((match) => match.index!);
    for (const from of edges) for (const to of edges) {
      if (from >= to || (edges.indexOf(from) + edges.indexOf(to)) % 7) continue;
      const view = mount(doc, policy, breaks);
      view.dispatch({ selection: EditorSelection.single(from, to) });
      view.dispatch(view.state.update({ ...view.state.replaceSelection(""), userEvent: "delete.selection" }));
      const cut = view.state.doc.toString();
      undo(view);
      expect(view.state.doc.toString(), `${from}-${to}`).toBe(doc);
      redo(view);
      expect(view.state.doc.toString(), `${from}-${to}`).toBe(cut);
      undo(view);
      expect(view.state.doc.toString(), `${from}-${to}`).toBe(doc);
      views.splice(views.indexOf(view), 1);
      view.destroy();
    }
  }, 60_000);
});
