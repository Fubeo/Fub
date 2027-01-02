import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { cardCode, cardRows } from "./card-rows";
import { markdownGrammar } from "./grammar";

// Dove le righe di una scheda aperta si staccano come nella scheda letta. Quanto
// si staccano è della pelle, e lo misura il banco (`bench/forma-ferma.mjs`).

/// Le righe del testo, con davanti il segno di quelle che hanno qualcosa di loro.
function rows(doc: string): string[] {
  const state = EditorState.create({ doc, extensions: markdown({ base: markdownGrammar }) });
  ensureSyntaxTree(state, doc.length, 10_000);
  const found = new Map(cardRows(state, 0, doc.length).map(({ from, row }) => [state.doc.lineAt(from).number, row]));
  return doc.split("\n").map((text, index) => `${found.get(index + 1) ?? ""}|${text}`);
}

describe("le righe di una scheda aperta", () => {
  it("una voce, un elenco e una citazione si staccano dalla riga scritta sopra; un a capo semplice no", () => {
    expect(rows("testo\nsegue\n- uno\n  segue\n- due\n  - dentro\n\n> cita\n> segue")).toEqual([
      "|testo", "|segue", "gap|- uno", "|  segue", "gap|- due", "gap|  - dentro", "|", "|> cita", "|> segue",
    ]);
  });

  it("dopo un titolo la distanza la dà il titolo", () => {
    expect(rows("# Titolo\n- uno")).toEqual(["|# Titolo", "|- uno"]);
  });

  it("i compiti stanno attaccati, e si stacca ciò che segue la loro lista", () => {
    expect(rows("- [ ] uno\n- [/] due\n  - [ ] dentro\n- [ ] tre")).toEqual([
      "|- [ ] uno", "|- [/] due", "|  - [ ] dentro", "gap|- [ ] tre",
    ]);
  });

  it("la riga vuota fra due compiti non conta, quella dopo la lista sì", () => {
    expect(rows("- [ ] uno\n\n- [ ] due\n\nfine")).toEqual(["|- [ ] uno", "none|", "|- [ ] due", "|", "|fine"]);
  });

  it("una riga col solo `>` è vuota, una riga bianca nel codice no", () => {
    expect(rows("> uno\n>\n> due\n\n```\na\n  \nb\n```")).toEqual([
      "|> uno", "blank|>", "|> due", "|", "|```", "|a", "|  ", "|b", "|```",
    ]);
  });
});

describe("il codice di una scheda aperta", () => {
  const code = (doc: string) => {
    const state = EditorState.create({ doc, extensions: markdown({ base: markdownGrammar }) });
    ensureSyntaxTree(state, doc.length, 10_000);
    return cardCode(state, 0, doc.length).map(({ from, fence, text, indent, depth, first, last }) => {
      const line = state.doc.lineAt(from);
      const edges = `${first ? " prima" : ""}${last ? " ultima" : ""}`;
      return `${line.number} ${fence ? "chiusa" : text === null ? "vuota" : `${indent} ${depth} «${state.sliceDoc(text, line.to)}»`}${edges}`;
    });
  };

  it("si stacca da ciò che ha sopra e sotto, attaccato o no", () => {
    expect(rows("testo\n```\na\n\nb\n```\nsotto\n\n    c\n\nfine")).toEqual([
      "|testo", "gap|```", "|a", "|", "|b", "|```", "gap|sotto", "|", "|    c", "|", "|fine",
    ]);
    expect(rows("# Titolo\n```\na\n```\n- voce\n  ```\n  b\n  ```")).toEqual([
      "|# Titolo", "|```", "|a", "|```", "gap|- voce", "gap|  ```", "|  b", "|  ```",
    ]);
  });

  it("i recinti si chiudono, il rientro del codice resta", () => {
    expect(code("```js\na\n\n  b\n```")).toEqual(["1 chiusa", "2 0 0 «a» prima", "3 0 0 «»", "4 0 0 «  b» ultima", "5 chiusa"]);
  });

  it("il rientro scritto per la voce, la citazione o i quattro spazi non è codice", () => {
    expect(code("- voce\n\n  ```\n  a\n    b\n  ```")).toEqual(["3 chiusa", "4 2 1 «a» prima", "5 2 1 «  b» ultima", "6 chiusa"]);
    expect(code("> ```\n> a\n> ```")).toEqual(["1 chiusa", "2 0 0 «a» prima ultima", "3 chiusa"]);
    expect(code("    a\n      b")).toEqual(["1 4 0 «a» prima", "2 4 0 «  b» ultima"]);
    expect(code("\ta")).toEqual(["1 4 0 «a» prima ultima"]);
  });

  it("un recinto senza righe, o col segno di una voce davanti, resta a vista", () => {
    expect(code("```\n```")).toEqual(["1 vuota", "2 vuota"]);
    expect(code("- ```\n  a\n  ```")).toEqual(["1 vuota", "2 2 1 «a» prima ultima", "3 chiusa"]);
  });

  it("un diagramma e un riquadro hanno il disegno loro", () => {
    expect(code("```mermaid\ngraph TD\n```\n\n> [!note]\n> ```\n> a\n> ```")).toEqual([]);
  });
});
