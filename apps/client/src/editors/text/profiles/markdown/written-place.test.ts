// Ciò che il menu legge di un blocco di codice e di un link com'è scritto: il
// codice senza i segni del suo contenitore, la lingua senza il titolo, e gli
// stessi link che segue il clic.
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { codeBodyText, codeFenceAt, setLanguage, unwrapFence } from "./code-fence";
import { codeBlockAt, linkAt, tagAt } from "./menu";
import { linkAt as clicked } from "./open-link";
import { parsed } from "./test-support";

const stateOf = (doc: string): EditorState => parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] }));
const fenceIn = (state: EditorState) => codeFenceAt(state, state.doc.toString().indexOf("uno"))!;

const QUOTE = "> prima\n> ```js title=\"a\"\n> uno\n>\n>   due\n> ```\n> dopo\n";
const LIST = "- voce\n  ```\n  uno\n\n    due\n  ```\n- altra\n";

describe("il blocco di codice", () => {
  it("si copia intero e senza i segni della citazione o dell'elenco", () => {
    for (const doc of [QUOTE, LIST]) {
      const state = stateOf(doc);
      expect(codeBodyText(state, fenceIn(state)).replace(/\n$/, ""), doc).toBe("uno\n\n  due");
      expect(codeBlockAt(state, doc.indexOf("due"))!.code, doc).toBe(codeBodyText(state, fenceIn(state)));
    }
  });

  it("tolto, lascia tutte le sue righe dentro il loro contenitore", () => {
    const after = (doc: string) => { const state = stateOf(doc); return state.update(unwrapFence(state, fenceIn(state))).state.doc.toString(); };
    expect(after(QUOTE)).toBe("> prima\n> uno\n>\n>   due\n> dopo\n");
    expect(after(LIST)).toBe("- voce\n  uno\n\n    due\n- altra\n");
    expect(after("- ```\n  uno\n  ```\n")).toBe("- uno\n");
    expect(after("```js\n  uno\ndue\n```\nx")).toBe("  uno\ndue\nx");
    expect(after("```js\nuno\ndue")).toBe("uno\ndue");
    const empty = stateOf("a\n\n```js\n```\n\nb");
    expect(empty.update(unwrapFence(empty, codeFenceAt(empty, 5)!)).state.doc.toString()).toBe("a\n\n\n\nb");
  });

  it("ha per lingua la prima parola, e cambiarla o toglierla non perde il titolo", () => {
    const state = stateOf(QUOTE);
    expect(codeBlockAt(state, QUOTE.indexOf("uno"))!.language).toBe("js");
    const named = (language: string) => state.update(setLanguage(state, fenceIn(state), language)).state.doc.line(2).text;
    expect(named("python")).toBe("> ```python title=\"a\"");
    expect(named("")).toBe("> ```text title=\"a\"");
    const bare = stateOf("```js\nuno\n```");
    expect(bare.update(setLanguage(bare, fenceIn(bare), "")).state.doc.line(1).text).toBe("```");
  });
});

describe("il link sotto il puntatore", () => {
  it("è quello che segue il clic, con le parentesi, gli spazi, le definizioni e gli indirizzi", () => {
    const rows = [
      ["[a](https://x.it/a_(b))", "https://x.it/a_(b)", "a", undefined],
      ["[a](<b c.md>)", "b c.md", "a", undefined],
      ["[a](b.md 'titolo')", "b.md", "a", undefined],
      ["[a][r]\n\n[r]: https://x.it", "https://x.it", "a", "reference"],
      ["<https://x.it>", "https://x.it", "https://x.it", "address"],
      ["<a@b.it>", "mailto:a@b.it", "a@b.it", "address"],
      ["https://x.it/a. Poi", "https://x.it/a", "https://x.it/a", "address"],
    ] as const;
    for (const [doc, url, text, form] of rows) {
      const found = linkAt(stateOf(doc), 2);
      expect(found, doc).toMatchObject({ kind: "link", embed: false, url, text });
      expect(found?.kind === "link" ? found.form : null, doc).toBe(form);
      expect(clicked(stateOf(doc), 2), doc).toEqual({ kind: "url", href: url });
    }
    expect(linkAt(stateOf("![a](b.png)"), 3)).toMatchObject({ kind: "link", embed: true, url: "b.png" });
    expect(linkAt(stateOf("vedi [[B#c|d]]"), 8)).toMatchObject({ kind: "wikilink", page: "B", heading: "c", text: "d", from: 5, to: 14 });
    expect(linkAt(stateOf("[#^x] [[#^x]]"), 9)).toMatchObject({ kind: "wikilink", page: "", block: "x" });
  });

  it("dentro il codice non c'è, e nemmeno un tag", () => {
    for (const doc of ["`[[B]]`", "`https://x.it`", "`[a](b.md)`", "```\n[[B]]\n```"]) expect(linkAt(stateOf(doc), 5), doc).toBeNull();
    expect(tagAt(stateOf("`#tag`"), 3)).toBeNull();
  });
});
