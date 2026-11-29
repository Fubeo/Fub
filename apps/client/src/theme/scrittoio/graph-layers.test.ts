// I livelli del grafo (UX-025): la shell scrive la barra e la legenda prima
// della tela (`panels/graph.ts`), e la tela è posizionata. Un pezzo
// galleggiante scritto prima, senza un suo `z-index`, finisce sotto la tela:
// la legenda c'era nel DOM, ma non si vedeva, e nemmeno il suo anello del
// fuoco.
import { describe, expect, it } from "vitest";
import graph from "./skin/graph.css?raw";

/// Il valore di `property` nelle regole che hanno esattamente `selector`.
function declared(css: string, selector: string, property: string): string | null {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let value: string | null = null;
  for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]!.split(/,(?![^()]*\))/).map((each) => each.trim());
    if (!selectors.includes(selector)) continue;
    const found = new RegExp(`(?:^|;)\\s*${property.replace(/-/g, "\\-")}\\s*:\\s*([^;]+)`).exec(match[2]!);
    if (found) value = found[1]!.trim();
  }
  return value;
}

describe("i livelli del grafo", () => {
  // Quelli che `panels/graph.ts` appende prima di `.graph-viewport`.
  for (const selector of [".graph-toolbar", ".graph-legend"]) {
    it(`${selector}, scritto prima della tela, le sta sopra`, () => {
      expect(declared(graph, selector, "position")).toBe("relative");
      expect(Number(declared(graph, selector, "z-index"))).toBeGreaterThan(0);
    });
  }
});
