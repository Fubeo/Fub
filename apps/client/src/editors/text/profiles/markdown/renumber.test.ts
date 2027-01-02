import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { markdownGrammar } from "./grammar";
import { renumberLists } from "./renumber";

// La rinumerazione dopo una cancellazione o uno spostamento (D4).

const after = (doc: string, from: number, to: number, insert = "", userEvent = "delete.backward") => {
  const state = EditorState.create({ doc, extensions: renumberLists });
  return state.update({ changes: { from, to, insert }, userEvent }).state.doc.toString();
};

describe("rinumerare gli elenchi", () => {
  it("togliere una voce rinumera quelle che seguono", () => {
    const doc = "1. a\n2. b\n3. c\n4. d";
    expect(after(doc, doc.indexOf("2."), doc.indexOf("3."))).toBe("1. a\n2. c\n3. d");
  });

  it("tiene il numero d'inizio e il delimitatore", () => {
    const doc = "3) a\n4) b\n5) c";
    expect(after(doc, 0, doc.indexOf("4)"))).toBe("3) b\n4) c");
  });

  it("i sottoelenchi contano per conto loro", () => {
    const doc = "1. a\n   1. x\n   2. y\n2. b\n3. c";
    expect(after(doc, doc.indexOf("2. b"), doc.indexOf("3. c"))).toBe("1. a\n   1. x\n   2. y\n2. c");
    expect(after(doc, doc.indexOf("   1. x"), doc.indexOf("   2. y"))).toBe("1. a\n   1. y\n2. b\n3. c");
  });

  it("il numero d'inizio vale per la sua tratta, non per un'altra vicina", () => {
    const nested = "3. Tre\n4. Quattro\n   1. Sotto uno\n   2. Sotto due";
    expect(after(nested, nested.indexOf("4."), nested.indexOf("   1."))).toBe("3. Tre\n   1. Sotto uno\n   2. Sotto due");
    const quoted = "3. Tre\n4. Quattro\n> 1. citata";
    expect(after(quoted, quoted.indexOf("4."), quoted.indexOf("> 1."))).toBe("3. Tre\n> 1. citata");
    // Incollato sotto, un altro elenco tiene il suo numero.
    expect(after("3. a\n4. b", 9, 9, "\n\nTesto\n\n7. sette", "input.paste")).toBe("3. a\n4. b\n\nTesto\n\n7. sette");
  });

  it("tolto tutto un elenco fino all'inizio di un altro, quello che resta tiene i suoi numeri", () => {
    const doc = "1. a\n2. b\n\nTesto\n\n7. sette\n8. otto";
    expect(after(doc, 0, doc.indexOf("7."))).toBe("7. sette\n8. otto");
    expect(after(doc, 0, doc.indexOf("7."), "x\n\n", "input.paste")).toBe("x\n\n7. sette\n8. otto");
    // Senza niente in mezzo i numeri dicono comunque due elenchi.
    const near = "1. a\n2. b\n\n7. sette\n8. otto";
    expect(after(near, 0, near.indexOf("7."))).toBe("7. sette\n8. otto");
    // Le voci dello stesso elenco continuano invece dal numero d'inizio.
    const same = "3. a\n4. b\n\n5. c\n6. d";
    expect(after(same, 0, same.indexOf("5."))).toBe("3. c\n4. d");
  });

  it("uno spostamento rinumera; una battuta no", () => {
    expect(after("1. b\n2. a", 0, 9, "2. a\n1. b", "move.line")).toBe("1. a\n2. b");
    expect(after("1. a\n2. b", 9, 9, "x", "input.type")).toBe("1. a\n2. bx");
  });

  it.each([
    ["un recinto", "```\n1. uno\nz\n5. due\n9. tre\n```"],
    ["un recinto non chiuso", "```\n1. uno\nz\n5. due\n9. tre"],
    ["un recinto citato", "> ```\n> 1. uno\n> z\n> 5. due\n> 9. tre\n> ```"],
    ["un valore delle proprietà", "---\nnota: |\n  1. uno\n  z\n  5. due\n  9. tre\n---\ntesto"],
    ["un commento", "<!--\n1. uno\nz\n5. due\n9. tre\n-->"],
  ])("dentro %s i numeri sono di chi li ha scritti", (_where, doc) => {
    const at = doc.indexOf("z");
    const state = EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), renumberLists] });
    for (const [from, to] of [[at, at + 1], [doc.indexOf("5. "), doc.indexOf("9. ")]] as const) {
      const next = state.update({ changes: { from, to }, userEvent: "delete.backward" }).state.doc.toString();
      expect(next).toBe(doc.slice(0, from) + doc.slice(to));
    }
    // Togliere la riga che apre non fa del suo testo un elenco da contare.
    const opened = doc.indexOf("1. ");
    const cut = doc.lastIndexOf("\n", opened) + 1;
    expect(state.update({ changes: { from: 0, to: cut }, userEvent: "delete.backward" }).state.doc.toString()).toBe(doc.slice(cut));
  });

  it("un recinto incollato tiene i suoi numeri, un elenco accanto si conta", () => {
    const code = "```\n1. uno\n5. due\n```\n";
    expect(after("testo\n", 6, 6, code, "input.paste")).toBe(`testo\n${code}`);
    const doc = "```\nx\n```\n1. a\n2. b\n3. c";
    const state = EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), renumberLists] });
    const from = doc.indexOf("2. b");
    expect(state.update({ changes: { from, to: from + 5 }, userEvent: "delete.backward" }).state.doc.toString()).toBe("```\nx\n```\n1. a\n2. c");
  });

  it("tocca soltanto le cifre che cambiano, anche in una citazione", () => {
    const state = EditorState.create({ doc: "> 1. a\n> 2. b\n> 3. c", extensions: renumberLists });
    const tr = state.update({ changes: { from: 7, to: 14 }, userEvent: "delete.backward" });
    expect(tr.state.doc.toString()).toBe("> 1. a\n> 2. c");
  });
});
