// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { forceParsing } from "@codemirror/language";
import { EditorSelection, EditorState, type Transaction, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { fileText, insertedLineBreaks } from "../../line-breaks";
import { moveToColumn } from "./callout";
import { lineText } from "./color";
import { summaryEnter } from "./details-live";
import { markdownGrammar } from "./grammar";
import { formulaAt } from "./menu";
import { blockTexRange } from "./math-open";
import { baseInsertion } from "./slash";

// Lo stesso gesto in una nota LF e in una tutta CRLF (#394): un a capo conta
// una posizione in tutte e due, e il testo e il cursore sono gli stessi. `|` è
// il cursore.

function stateOf(marked: string, breaks: string): EditorState {
  const at = marked.indexOf("|");
  const state = EditorState.create({
    doc: marked.replace("|", "").split("\n").join(breaks),
    selection: EditorSelection.cursor(Math.max(0, at)),
    extensions: [...(breaks === "\n" ? [] : [EditorState.lineSeparator.of(breaks)]), markdown({ base: markdownGrammar }), insertedLineBreaks()],
  });
  const view = new EditorView({ state });
  forceParsing(view, state.doc.length, 5000);
  return view.state;
}
const show = (state: EditorState): string => {
  const text = state.doc.toString();
  return `${text.slice(0, state.selection.main.head)}|${text.slice(state.selection.main.head)}`;
};
const both = (marked: string, act: (state: EditorState) => TransactionSpec | null): string[] =>
  ["\n", "\r\n"].map((breaks) => {
    const state = stateOf(marked, breaks);
    const spec = act(state);
    return spec ? show(state.update(spec).state) : "niente";
  });

describe("le posizioni in una nota CRLF", () => {
  it("il testo del file ha i suoi a capo, le posizioni no", () => {
    const state = stateOf("a\nb|", "\r\n");
    expect(fileText(state)).toBe("a\r\nb");
    expect(fileText(state, 1, 3)).toBe("\r\nb");
    expect(state.doc.sliceString(0)).toBe("a\nb");
  });

  it("Invio nel titolo di un ripiegabile", () => {
    const [lf, crlf] = both("<details>\n<summary>Ti|tolo</summary>\n\ntesto\n\n</details>", summaryEnter);
    expect(lf).toBe("<details>\n<summary>Titolo</summary>\n\n|\n\n\ntesto\n\n</details>");
    expect(crlf).toBe(lf);
  });

  it("Tab in una colonna vuota", () => {
    const [lf, crlf] = both("> [!columns]\n> > [!column]\n> > un|o\n>\n> > [!column]\n\nfine", (state) => {
      let made: Transaction | null = null;
      moveToColumn(1)({ state, dispatch: (tr) => { made = tr; } });
      return made;
    });
    expect(lf).toBe("> [!columns]\n> > [!column]\n> > uno\n>\n> > [!column]\n> > |\n\nfine");
    expect(crlf).toBe(lf);
  });

  it("una Base dal «/»: il cursore, e dove comincia l'embed", () => {
    for (const marked of ["A\n/base|\nB", "Una riga /base|", "A\n\n/base|\n\nB"]) {
      const places = ["\n", "\r\n"].map((breaks) => {
        const state = stateOf(marked, breaks);
        const { head } = state.selection.main;
        const made = baseInsertion(state, head - 5, head, "E");
        const next = state.update({ changes: { from: made.from, to: made.to, insert: made.insert }, selection: { anchor: made.cursor } }).state;
        return [show(next), next.doc.sliceString(made.embed, made.embed + 1)];
      });
      expect(places[0]![1]).toBe("E");
      expect(places[1]).toEqual(places[0]);
    }
  });

  it("il colore di un testo il cui tag va a capo", () => {
    const ranges = ["\n", "\r\n"].map((breaks) => {
      const state = stateOf("<span\nclass=\"fub-color-red\">ros|so</span>", breaks);
      const range = lineText(state, 0, state.doc.length);
      return range && state.doc.sliceString(range.from, range.to);
    });
    expect(ranges).toEqual(["rosso", "rosso"]);
  });

  it("una formula in riga di un paragrafo su più righe", () => {
    for (const breaks of ["\n", "\r\n"]) {
      const state = stateOf("uno\ndue $x|$ ed\naltro", breaks);
      expect(formulaAt(state, state.selection.main.head)).toMatchObject({ from: 8, to: 11, tex: "x" });
    }
  });

  it("il TeX di un blocco `$$`", () => {
    for (const breaks of ["\n", "\r\n"]) {
      const range = blockTexRange(stateOf("a\n\n$$\nx\ny\n$$|", breaks), 3);
      expect(range).toEqual({ from: 6, to: 9 });
    }
  });
});
