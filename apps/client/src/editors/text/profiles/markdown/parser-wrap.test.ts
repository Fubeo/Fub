// @vitest-environment happy-dom
//
// Il parser Markdown avvolge l'analisi mista (HTML e blocchi di codice) una
// volta sola: ogni involucro ripercorre l'albero intero a ogni ripresa, cioè a
// ogni tasto, e due involucri uno sull'altro erano due giri.
import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { language, type Language } from "@codemirror/language";
import { markdownGrammar, markdownSupport } from "./grammar";
import { createMarkdownProfile } from "./profile";
import { stateOfSource } from "./blocks/sync-to";

/// Gli involucri del parser: un campo interno di `@lezer/markdown`, letto qui
/// perché è proprio quello che costa a ogni tasto.
function wrappers(lang: Language | null): number {
  return (lang?.parser as unknown as { wrappers: readonly unknown[] }).wrappers.length;
}

/// I nomi dei nodi dal punto `at` alla radice.
function chain(lang: Language, text: string, at: number): string[] {
  const out: string[] = [];
  for (let node: { name: string; parent: unknown } | null = lang.parser.parse(text).resolveInner(at, 1); node; node = node.parent as typeof node) out.push(node.name);
  return out;
}

describe("il parser Markdown", () => {
  it("nell'editor avvolge l'analisi mista una volta sola, in Scrittura e in Sorgente", () => {
    for (const live of [true, false]) {
      const profile = createMarkdownProfile({
        callbacks: { openWikilink() {}, searchTag() {} },
        completions: { searchNotes: async () => [], listTags: async () => [] },
      });
      profile.setLivePreview(live);
      const state = EditorState.create({ extensions: profile.extensions() });
      expect(wrappers(state.facet(language))).toBe(1);
    }
  });

  it("una volta sola anche fuori dall'editor: la grammatica della shell e i Blocchi", () => {
    expect(wrappers(markdownGrammar)).toBe(1);
    expect(wrappers(stateOfSource("# T\n").facet(language))).toBe(1);
  });

  it("legge i blocchi di codice nel loro linguaggio, e il resto come la grammatica della shell", () => {
    const md = markdownSupport((info) => (info === "md" ? markdownGrammar : null)).language;
    const text = "[^1]: nota\n\n```md\n# dentro\n```\n";
    const at = text.indexOf("# dentro") + 2;
    expect(chain(md, text, at)).toContain("ATXHeading1");
    expect(chain(markdownGrammar, text, at)).not.toContain("ATXHeading1");
    // La definizione di nota resta un paragrafo, come nella grammatica.
    expect(md.parser.parse(text).topNode.firstChild?.name).toBe("Paragraph");
  });
});
