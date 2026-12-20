// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { EditorSelection, Prec } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { markdownGrammar } from "./grammar";
import { createTextEngine } from "../../engine";
import { livePreview } from "./livepreview";
import { liveReveal } from "../../live-reveal";
import { parsedView } from "./test-support";

const open: (() => void)[] = [];
afterEach(() => open.splice(0).forEach((close) => close()));

/// Una riga con `|` dove il browser mette la fine visibile: happy-dom non
/// misura il testo, e senza coordinate Fine andrebbe in fondo alla riga.
function pressEnd(marked: string, shift = false): string {
  const at = marked.indexOf("¦");
  const doc = marked.replace("¦", "");
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {},
    onSelectionChange() {},
    extensions: () => [
      markdown({ base: markdownGrammar }),
      Prec.highest(liveReveal.of("mai")),
      livePreview({ openWikilink() {}, searchTag() {} }),
    ],
  });
  open.push(() => { engine.destroy(); parent.remove(); });
  engine.setDoc(doc);
  const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>(".cm-editor")!)!;
  parsedView(view);
  view.dispatch({ selection: { anchor: 0 } });
  view.moveToLineBoundary = () => EditorSelection.cursor(at, -1);
  runScopeHandlers(view, new KeyboardEvent("keydown", { key: "End", shiftKey: shift }), "editor");
  const { anchor, head } = view.state.selection.main;
  expect(anchor).toBe(shift ? 0 : head);
  return `${doc.slice(0, head)}¦${doc.slice(head)}`;
}

describe("Fine dopo un collegamento, in Live", () => {
  it.each([
    ["un wikilink", "T1 [[Alpha¦]]", "T1 [[Alpha]]¦"],
    ["un wikilink con l'alias", "T1 [[Alpha|la prima¦]]", "T1 [[Alpha|la prima]]¦"],
    ["un collegamento", "T1 [guida¦](https://a.b/c)", "T1 [guida](https://a.b/c)¦"],
    ["un indirizzo con le parentesi", "T1 [guida¦](https://a.b/c_(d))", "T1 [guida](https://a.b/c_(d))¦"],
    ["nel grassetto, che continua", "T1 **[[Alpha¦]]**", "T1 **[[Alpha]]¦**"],
    ["il grassetto da solo", "T1 **forte¦**", "T1 **forte¦**"],
    ["il testo semplice", "T1 fine¦", "T1 fine¦"],
  ])("%s", (_name, marked, expected) => {
    expect(pressEnd(marked)).toBe(expected);
    expect(pressEnd(marked, true)).toBe(expected);
  });
});
