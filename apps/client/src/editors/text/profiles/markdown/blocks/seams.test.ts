import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState, type Extension, type TransactionSpec } from "@codemirror/state";
import { smartLists } from "../../../smart-lists";
import { parsed, withStarvedParser } from "../test-support";
import { markdownGrammar } from "../grammar";
import { renumberLists } from "../renumber";
import { blockModel } from "./model";
import { moveRun, nestRun } from "./move";
import { deleteRun, duplicateRun } from "./selection";
import { transformTo, type TransformTarget } from "./transform";

// I blocchi che un gesto non tocca restano quelli di prima: dove due vicini
// nuovi si leggerebbero insieme si aggiunge una riga vuota, e soltanto lì.

function stateOf(doc: string, extra: Extension = smartLists.of(false)): EditorState {
  return parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), blockModel, extra] }));
}
const blocksOf = (state: EditorState) => state.field(blockModel).blocks;
const at = (state: EditorState, line: string) => blocksOf(state).findIndex((block) => state.sliceDoc(block.from, block.to).trimStart().startsWith(line));
const run = (state: EditorState, line: string) => ({ first: at(state, line), last: at(state, line) });
const after = (state: EditorState, spec: TransactionSpec | null): string => state.update(spec!).state.sliceDoc();

describe("eliminare", () => {
  const gone = (doc: string, line: string) => {
    const state = stateOf(doc);
    return after(state, deleteRun(state, blocksOf(state), run(state, line)));
  };

  it("i vicini che si leggerebbero insieme si staccano", () => {
    expect(gone("Testo\n1. a\n2. b", "1. a")).toBe("Testo\n\n2. b");
    expect(gone("- x\n1. a\n2. b", "1. a")).toBe("- x\n\n2. b");
    expect(gone("> x\n# T\nDue\n===", "# T")).toBe("> x\n\nDue\n===");
    expect(gone("Uno\n# T\nDue\n===", "# T")).toBe("Uno\n\nDue\n===");
    expect(gone("- a\n  1. b\n  2. c", "1. b")).toBe("- a\n\n  2. c");
  });

  it("dove non serve non si aggiunge niente", () => {
    expect(gone("- a\n- b\n- c", "- b")).toBe("- a\n- c");
    expect(gone("# A\nUno\n# B", "Uno")).toBe("# A\n# B");
    expect(gone("Uno\n# T\n- a", "# T")).toBe("Uno\n- a");
    expect(gone("# A\n# T\nDue\n===", "# T")).toBe("# A\nDue\n===");
  });

  it("un numero che la rinumerazione rifà 1 sta sotto il testo da solo", () => {
    const state = stateOf("Testo\n1. a\n2. b", renumberLists);
    expect(after(state, deleteRun(state, blocksOf(state), run(state, "1. a")))).toBe("Testo\n1. b");
  });
});

describe("spostare e duplicare", () => {
  it("la voce numerata rimasta sotto un punto non entra nel suo testo", () => {
    const state = stateOf("* x\n\n1. a\n2. b");
    const spec = moveRun(state, blocksOf(state), run(state, "* x"), 1)!;
    const next = parsed(state.update(spec).state);
    expect(blocksOf(next).map((block) => next.sliceDoc(block.from, block.to))).toEqual(["1. a", "* x", "2. b"]);
    expect(next.sliceDoc(spec.moved.from, spec.moved.to)).toBe("* x");
  });

  it("le posizioni dette tengono conto della riga aggiunta", () => {
    const state = stateOf("Uno\n# T\nDue\n===");
    const spec = moveRun(state, blocksOf(state), run(state, "# T"), 1)!;
    const next = state.update(spec).state;
    expect(next.sliceDoc()).toBe("Uno\n\nDue\n===\n\n# T");
    expect(next.sliceDoc(spec.moved.from, spec.moved.to)).toBe("# T");
    expect(spec.origin(next.doc.line(3).from)).toBe(state.doc.line(3).from);
    expect(spec.origin(spec.moved.from)).toBe(state.doc.line(2).from);
    expect(spec.follow(state.doc.line(2).from)).toBe(spec.moved.from);
  });

  it("annidare la prima voce di un elenco numerato che non parte da 1", () => {
    const state = stateOf("- a\n- z\n\n2. b\n3. c");
    const spec = nestRun(state, blocksOf(state), run(state, "2. b"), at(state, "- a"))!;
    const next = parsed(state.update(spec).state);
    expect(blocksOf(next).map((block) => next.sliceDoc(block.from, block.to).split("\n")[0]!)).toEqual(["- a", "  2. b", "- z", "3. c"]);
  });

  it("la copia di una tratta mista", () => {
    const state = stateOf("2. b\n- x");
    const next = parsed(state.update(duplicateRun(state, blocksOf(state), { first: 0, last: 1 })).state);
    expect(next.sliceDoc()).toBe("2. b\n- x\n\n2. b\n- x");
    expect(next.sliceDoc(next.selection.main.from, next.selection.main.to)).toBe("2. b\n- x");
  });
});

describe("trasformare", () => {
  const turned = (marked: string, target: TransformTarget): string => {
    const cursor = marked.indexOf("|");
    const base = stateOf(marked.replace("|", ""));
    const state = base.update({ selection: { anchor: cursor } }).state;
    let next = state;
    transformTo(target)({ state, dispatch: (tr) => { next = tr.state; } });
    const { head } = next.selection.main;
    return `${next.sliceDoc(0, head)}|${next.sliceDoc(head)}`;
  };

  it("il vicino resta fuori", () => {
    expect(turned("# T|\nTesto sotto", "bullet")).toBe("- T|\n\nTesto sotto");
    expect(turned("- a\n- b|\n- c", "paragraph")).toBe("- a\n\nb|\n- c");
    expect(turned("Uno\n# T|", "paragraph")).toBe("Uno\n\nT|");
    expect(turned("1. a|\n2. b", "bullet")).toBe("- a|\n\n2. b");
    expect(turned("- a|\n- b", "details").replace("|", "")).toBe("<details>\n<summary>a</summary>\n\n</details>\n\n- b");
  });

  it("l'indirizzo sotto il blocco non diventa testo del paragrafo dopo", () => {
    expect(turned("# T| ^k\nTesto", "code").replace("|", "")).toBe("```\nT\n```\n\n^k\n\nTesto");
    expect(turned("# T| ^k\nTesto", "details").replace("|", "")).toBe("<details>\n<summary>T</summary>\n\n</details>\n\n^k\n\nTesto");
  });

  it("due vicini trasformati insieme restano due", () => {
    const base = stateOf("- a\n- b\n- c");
    const state = base.update({ selection: { anchor: 0, head: base.doc.length } }).state;
    let next = state;
    transformTo("paragraph")({ state, dispatch: (tr) => { next = tr.state; } });
    expect(next.sliceDoc()).toBe("a\n\nb\n\nc");
  });

  it("dove non serve non si aggiunge niente", () => {
    expect(turned("- a\n- b|\n- c", "task")).toBe("- a\n- [ ] b|\n- c");
    expect(turned("Uno|\n# T", "heading1")).toBe("# Uno|\n# T");
  });
});

describe("la nota che il parser non finisce in tempo", () => {
  // Una nota più lunga di quanto l'albero legge da sé quando nasce lo stato.
  const doc = `${"Un paragrafo.\n\n".repeat(400)}Uno\n# T\nDue\n\n- a\n- b\n- c`;
  const gone = (state: EditorState, line: string, step?: number) => {
    const whole = stateOf(doc);
    const spec = withStarvedParser(() => deleteRun(state, blocksOf(whole), run(whole, line)), step);
    return state.changes(spec.changes!).apply(state.doc).toString();
  };

  it("i vicini si staccano dappertutto, senza saperlo dal parser", () => {
    const fresh = () => EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), blockModel] });
    expect(gone(fresh(), "# T")).toBe(doc.replace("Uno\n# T\nDue", "Uno\n\nDue"));
    expect(gone(fresh(), "- b")).toBe(doc.replace("- b\n", "\n"));
  });

  it("anche se è la rilettura dopo il gesto a non finire", () => {
    expect(gone(stateOf(doc), "- b", 10_000)).toBe(doc.replace("- b\n", "\n"));
  });
});
