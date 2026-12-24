// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import cases from "../../../../../__fixtures__/hidden-comments.json";
import { renderMarkdown } from "../render";
import { commentLevels, rangeIndex } from "./syntax";

function rendered(source: string): HTMLElement {
  const root = document.createElement("div");
  // Fra due blocchi non c'è uno spazio: qui serve per confrontare le parole.
  root.innerHTML = renderMarkdown(source).html.replace(/<(\/?(?:div|p|li))\b/g, " <$1");
  return root;
}

const words = (root: HTMLElement) => (root.textContent ?? "").replace(/\s+/g, " ").trim();

describe("i commenti %%…%%", () => {
  // Gli stessi casi li legge il provider (`tests/publish_hidden.rs`).
  it.each(cases as [string, string, boolean][])("%j si legge %j", (source, shown) => {
    expect(words(rendered(source))).toBe(shown);
  });

  it("un wikilink col commento, da solo nel suo contenitore, resta un link", () => {
    for (const source of [
      "[[altra|a %%segreto%%]]", "- [[altra|a %%segreto%%]]", "**[[altra|a %%segreto%%]]**", "x ^[[[altra|a %%segreto%%]]]",
      "> [!note] [[altra|a %%segreto%%]] b\n> c", "[[a#Uno %%segreto%%]]", "a [[altra|b %%segreto%%]] c",
    ]) {
      const link = rendered(source).querySelector<HTMLElement>("a.wikilink");
      expect(link, source).not.toBeNull();
      expect(link!.textContent, source).not.toContain("segreto");
    }
  });

  it("segnaposti, tooltip e tipo di un riquadro non dicono i commenti", () => {
    const embed = rendered("![[altra|a %%segreto%%]]").querySelector(".embed");
    expect(embed?.textContent).toBe("a");
    for (const source of [
      "x ![[altra|a %%segreto%%]]", '[a](https://e.it "b %%segreto%%")', '![a](b.png "c %%segreto%%")',
      '[a][r]\n\n[r]: https://e.it "b %%segreto%%"', "> [!note%%segreto%%] T\n> c",
    ]) expect(rendered(source).innerHTML, source).not.toContain("segreto");
  });

  it("una nota a piè di pagina citata solo da un commento non si legge", () => {
    expect(words(rendered("a %%[^n]%% b\n\n[^n]: segreto"))).toBe("a b");
  });
});

describe("gli intervalli che toccano un tratto", () => {
  it("sono quelli di una ricerca intera, anche annidati e a cavallo", () => {
    let seed = 7;
    const next = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
    for (let round = 0; round < 300; round += 1) {
      const ranges = Array.from({ length: next(12) }, () => {
        const from = next(30);
        return { from, to: from + 1 + next(12) };
      });
      const from = next(35), to = from + 1 + next(8);
      const expected = ranges.filter((range) => range.from < to && from < range.to).sort((a, b) => a.from - b.from || b.to - a.to);
      expect(rangeIndex(ranges)(from, to)).toEqual(expected);
    }
  });

  it("un atomo che copre tutto il livello lo svuota", () => {
    expect(commentLevels(0, 9, [], [{ from: 0, to: 9 }])).toEqual([[]]);
  });

  it("un paragrafo lunghissimo resta lineare", () => {
    const time = (count: number) => {
      const source = "**a** `b` ".repeat(count) + "%%";
      const start = performance.now();
      renderMarkdown(source);
      return performance.now() - start;
    };
    time(2_000);
    const small = Math.min(time(4_000), time(4_000));
    expect(Math.min(time(16_000), time(16_000)) / small).toBeLessThan(10);
  });
});
