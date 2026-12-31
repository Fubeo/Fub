import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { cardRows } from "./card-rows";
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
