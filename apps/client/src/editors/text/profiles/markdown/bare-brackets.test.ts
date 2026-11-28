import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { highlightTree } from "@lezer/highlight";
import { syntaxRefiners, syntaxStyle } from "../../theme";
import { bareBrackets } from "./bare-brackets";
import { markdownGrammar } from "./grammar";
import { parsed } from "./test-support";

/// I tratti di `word` che restano col segno del collegamento, come li dà
/// l'evidenziatore dell'editor (grammatica, stile e correzioni).
function linked(state: EditorState): string[] {
  const tree = syntaxTree(state);
  const refine = state.facet(syntaxRefiners).flatMap((refiner) => refiner(state, tree) ?? []);
  const out: string[] = [];
  highlightTree(tree, syntaxStyle, (from, to, given) => {
    let classes = given;
    for (const each of refine) classes = each(from, to, classes);
    if (classes.split(" ").includes("fub-syn-link")) out.push(state.sliceDoc(from, to));
  });
  return out;
}

const make = (doc: string) => parsed(EditorState.create({ doc, extensions: [markdownGrammar, bareBrackets] }));

describe("parentesi quadre senza collegamento", () => {
  it("restano testo: niente segno del collegamento sulle parole né sulle parentesi", () => {
    const state = make("(parentesi) [quadre] {graffe} e ![alt]");
    expect(linked(state)).toEqual([]);
    // Neanche il colore dei segni sulle parentesi.
    const tree = syntaxTree(state);
    const refine = state.facet(syntaxRefiners).flatMap((refiner) => refiner(state, tree) ?? []);
    highlightTree(tree, syntaxStyle, (from, to, given) => {
      let classes = given;
      for (const each of refine) classes = each(from, to, classes);
      if (state.sliceDoc(from, to).includes("[")) expect(classes).not.toContain("fub-syn-string");
    });
  });

  it("i collegamenti veri lo tengono: indirizzo, etichetta, definizione, nota, wikilink", () => {
    const doc = "[a](x) [b][r] [r] [R ] [c]() [^1] [[w]] ![[e]]\n\n[r]: https://esempio.it\n[^1]: nota";
    expect(linked(make(doc))).toEqual(expect.arrayContaining(["a", "b", "r", "R ", "c", "^1", "w", "e"]));
  });

  it("scrivere la definizione accende il collegamento, toglierla lo spegne", () => {
    let state = make("vedi [fonte]\n\n");
    expect(linked(state)).toEqual([]);
    state = parsed(state.update({ changes: { from: state.doc.length, insert: "[Fonte]: https://esempio.it" } }).state);
    expect(linked(state)).toContain("fonte");
    state = parsed(state.update({ changes: { from: 14, to: state.doc.length } }).state);
    expect(linked(state)).toEqual([]);
  });
});
