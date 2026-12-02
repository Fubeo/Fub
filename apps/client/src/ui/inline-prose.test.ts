// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { inlineProse, plainProse } from "./inline-prose";

/// I nodi come si leggono: `<code>…</code>`, `<strong>…</strong>` o testo.
function shape(nodes: Node[]): string[] {
  return nodes.map((node) =>
    node instanceof HTMLElement ? `<${node.localName}>${node.textContent}</${node.localName}>` : node.textContent ?? "",
  );
}

describe("la prosa in linea delle descrizioni (UX-024)", () => {
  it("il grassetto si vede grassetto, senza asterischi", () => {
    expect(shape(inlineProse("Le scelte **decise** restano"))).toEqual(["Le scelte ", "<strong>decise</strong>", " restano"]);
  });

  it("gli apici inversi diventano codice, e dentro un asterisco resta sintassi", () => {
    expect(shape(inlineProse("Scrivi `**testo**` o `> [!note]`"))).toEqual([
      "Scrivi ",
      "<code>**testo**</code>",
      " o ",
      "<code>> [!note]</code>",
    ]);
  });

  it("un segno che non si chiude resta com'è, e niente diventa HTML", () => {
    expect(shape(inlineProse("2 ** 3 e <b>no</b>"))).toEqual(["2 ** 3 e <b>no</b>"]);
    expect(inlineProse("")).toEqual([]);
  });

  it("il testo semplice toglie i segni e tiene le parole", () => {
    expect(plainProse("Le scelte **decise**, come `> [!note]`")).toBe("Le scelte decise, come > [!note]");
  });
});
