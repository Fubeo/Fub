import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { markdownGrammar } from "./grammar";
import { anchorAtCursor, writeAnchor } from "./anchor-link";
import { parsed } from "./test-support";

function state(doc: string, head: number) {
  return parsed(EditorState.create({ doc, selection: { anchor: head }, extensions: markdown({ base: markdownGrammar }) }));
}

const fixed = () => 0.5;

describe("anchorAtCursor", () => {
  it("sul titolo dà il suo testo, senza i cancelletti", () => {
    expect(anchorAtCursor(state("## Piano di lavoro ##\n\ntesto", 5))?.anchor).toEqual({ kind: "heading", text: "Piano di lavoro" });
    expect(anchorAtCursor(state("Titolo\n======\n", 2))?.anchor).toEqual({ kind: "heading", text: "Titolo" });
  });

  it("un titolo con un id scritto si collega per l'id", () => {
    expect(anchorAtCursor(state("# Capitolo ^cap1\n", 3))?.anchor).toEqual({ kind: "block", id: "cap1" });
    expect(anchorAtCursor(state("Capitolo ^cap1\n===\n", 3))).toEqual({ anchor: { kind: "block", id: "cap1" }, insert: null });
    expect(anchorAtCursor(state("Su due\nrighe ^cap1  \n---\n", 3))?.anchor).toEqual({ kind: "block", id: "cap1" });
  });

  it("un titolo che il suo testo non ritrova prende un id, al posto dei segni che lo chiudono", () => {
    expect(anchorAtCursor(state("# Con [[Nota]] dentro\n", 3))?.anchor).toEqual({ kind: "heading", text: "Con Nota dentro" });
    const write = (doc: string, head: number) => {
      const from = state(doc, head);
      const found = anchorAtCursor(from, fixed)!;
      let after = doc;
      writeAnchor(found)({ state: from, dispatch: (tr) => { after = tr.state.doc.toString(); } });
      expect(anchorAtCursor(state(after, head))).toEqual({ anchor: found.anchor, insert: null });
      return after;
    };
    expect(write("# Note\n\n# Note ##\n", 10)).toMatch(/^# Note\n\n# Note \^\w{6}\n$/);
    expect(write("Note\n===\n\nNote\n===\n", 11)).toMatch(/^Note\n===\n\nNote \^\w{6}\n===\n$/);
  });

  it("un paragrafo con l'id lo riusa, senza scrivere", () => {
    const found = anchorAtCursor(state("prima riga\nseconda ^esiste\n", 2));
    expect(found).toEqual({ anchor: { kind: "block", id: "esiste" }, insert: null });
  });

  it("a un paragrafo senza id ne dà uno nuovo in coda, anche da una voce di elenco", () => {
    const s = state("- voce uno\n- voce due  \n", 14);
    const found = anchorAtCursor(s, fixed)!;
    expect(found.anchor).toEqual({ kind: "block", id: "ssssss" });
    let next = s;
    writeAnchor(found)({ state: s, dispatch: (tr) => { next = tr.state; } });
    expect(next.doc.toString()).toBe("- voce uno\n- voce due ^ssssss  \n");
  });

  it("in una nota CRLF l'id va in coda al paragrafo di più righe, come in LF (#394)", () => {
    for (const nl of ["\n", "\r\n"]) {
      for (const [doc, expected] of [
        ["uno\ndue\n\nTre", "uno\ndue ^ssssss\n\nTre"],
        ["uno\ndue", "uno\ndue ^ssssss"],
      ]) {
        const s = parsed(EditorState.create({
          doc: doc!.replace(/\n/g, nl),
          selection: { anchor: 1 },
          extensions: [markdown({ base: markdownGrammar }), ...(nl === "\n" ? [] : [EditorState.lineSeparator.of(nl)])],
        }));
        let next = s;
        writeAnchor(anchorAtCursor(s, fixed)!)({ state: s, dispatch: (tr) => { next = tr.state; } });
        expect(next.sliceDoc()).toBe(expected!.replace(/\n/g, nl));
      }
    }
  });

  it("non riusa un id che il documento ha già", () => {
    let calls = 0;
    const random = () => (calls++ < 6 ? 0.5 : 0);
    const found = anchorAtCursor(state("vedi [[x#^ssssss]]\n\naltro", 22), random)!;
    expect(found.anchor).toEqual({ kind: "block", id: "aaaaaa" });
  });

  it("dove non c'è un titolo né un paragrafo non c'è un punto", () => {
    expect(anchorAtCursor(state("uno\n\n\n\ndue", 5))).toBeNull();
    expect(anchorAtCursor(state("```\ncodice\n```\n", 6))).toBeNull();
  });
});
