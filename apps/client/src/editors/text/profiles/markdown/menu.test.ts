// Le letture del menu del tasto destro: che cosa sta in un punto della nota.
import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { parsed } from "./test-support";
import { EditorState } from "@codemirror/state";
import { codeBlockAt, listItemAt, tagAt, taskAt } from "./menu";
import { blockAt } from "./block-groups";
import { headingAt } from "./heading-at";
import { slashPlace } from "./slash";

const stateOf = (doc: string): EditorState => parsed(EditorState.create({ doc, extensions: [markdown()] }));

describe("il punto sotto il tasto destro", () => {
  it("una voce di lista sa se può rientrare e uscire", () => {
    const state = stateOf("- uno\n  - due\n- tre\n1. quattro\n- [ ] cinque\n");
    expect(listItemAt(state, 2)).toEqual({ kind: "bullet", indent: false, dedent: false });
    expect(listItemAt(state, 10)).toEqual({ kind: "bullet", indent: false, dedent: true });
    expect(listItemAt(state, 16)).toEqual({ kind: "bullet", indent: true, dedent: false });
    expect(listItemAt(state, 22)?.kind).toBe("ordered");
    expect(listItemAt(state, 34)?.kind).toBe("task");
    expect(listItemAt(stateOf("testo\n"), 2)).toBeNull();
  });

  it("un divisore, un codice rientrato, le proprietà e una voce in una citazione non sono una voce di elenco", () => {
    for (const doc of ["* * *", "- - -", "testo\n\n    - voce", "---\ntags:\n  - voce\n---\n", "> - voce"]) {
      const pos = Math.max(0, doc.indexOf("- voce"));
      expect(listItemAt(stateOf(doc), pos), doc).toBeNull();
    }
  });

  it("una voce rientra anche dopo le righe che continuano quella sopra", () => {
    for (const doc of ["- uno\n  continua\n- due", "- uno\ncontinua\n- due", "- uno\n\n  altro\n\n- due", "- uno\n  - dentro\n- due"]) {
      expect(listItemAt(stateOf(doc), doc.length)?.indent, doc).toBe(true);
    }
    for (const doc of ["- due", "testo\n\n- due", "- uno\n\ntesto\n\n- due"]) {
      expect(listItemAt(stateOf(doc), doc.length)?.indent, doc).toBe(false);
    }
  });

  it("un collegamento di una lettera in cima a una voce non è una casella", () => {
    for (const doc of ["- [A](https://a.it)", "1. [x](https://a.it)", "- [A][rif]", "- [1]: nota", "- [x]unito"]) {
      const state = stateOf(doc);
      expect(taskAt(state, 3), doc).toBeNull();
      expect(blockAt(state, 3)?.kind, doc).not.toBe("task");
      expect(slashPlace(stateOf(`${doc}\n`), doc.length + 1, doc.length + 1).above, doc).toBe("list");
    }
    expect(taskAt(stateOf("- [ ] fare"), 0)).toEqual({ symbol: 3, checked: false });
    expect(taskAt(stateOf("  2) [x]"), 0)).toEqual({ symbol: 6, checked: true });
    expect(taskAt(stateOf("- [/]\tin corso"), 0)).toEqual({ symbol: 3, checked: true });
    expect(taskAt(stateOf("> - [x] citato"), 4)).toEqual({ symbol: 5, checked: true });
  });

  it("la sezione di un titolo arriva al titolo seguente dello stesso livello, fuori dal codice", () => {
    const doc = "## Uno\ntesto\n```\n## non conta\n```\n### Sotto\nancora\n\n## Due\n";
    const state = stateOf(doc);
    const section = headingAt(state, 2)!;
    expect(doc.slice(section.from, section.to)).toBe("## Uno\ntesto\n```\n## non conta\n```\n### Sotto\nancora");
    expect(headingAt(stateOf("## Formula ##\n"), 1)?.name).toBe("Formula");
    expect(headingAt(state, 8)).toBeNull();
  });

  it("un titolo sottolineato o rientrato è un titolo, e chiude la sezione di prima", () => {
    const doc = "# Uno\ntesto\n\nDue\n===\nsotto\n\n  # Tre\nfine\n";
    const state = stateOf(doc);
    const text = (pos: number) => {
      const found = headingAt(state, pos);
      return found && [found.level, found.name, doc.slice(found.from, found.to)];
    };
    expect(text(2)).toEqual([1, "Uno", "# Uno\ntesto"]);
    const two = [1, "Due", "Due\n===\nsotto"];
    expect(text(doc.indexOf("Due") + 1)).toEqual(two);
    expect(text(doc.indexOf("===") + 1), "sulla sottolineatura").toEqual(two);
    expect(text(doc.indexOf("  #")), "nel rientro").toEqual([1, "Tre", "  # Tre\nfine"]);
    expect(headingAt(stateOf("---\ntitolo: x\n---\ntesto\n"), 6), "le proprietà").toBeNull();
    expect(headingAt(stateOf("> # Citato\n"), 4), "in una citazione").toBeNull();
  });

  it("un tag si legge fuori dal codice, e il blocco di codice dice dove sta il linguaggio", () => {
    const state = stateOf("Vedi #esame qui\n```py\n#non\n```\n");
    expect(tagAt(state, 7)).toEqual({ name: "esame", from: 5, to: 11 });
    expect(tagAt(state, 2)).toBeNull();
    expect(tagAt(state, 24)).toBeNull();
    const code = codeBlockAt(state, 24)!;
    expect(code.language).toBe("py");
    expect(state.sliceDoc(code.info.from, code.info.to)).toBe("py");
    const bare = stateOf("```\nx\n```\n");
    const empty = codeBlockAt(bare, 4)!;
    expect(empty.info).toEqual({ from: 3, to: 3 });
  });
});
