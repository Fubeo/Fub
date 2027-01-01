import { describe, expect, it } from "vitest";
import { rootLink, vaultLink } from "./vault-link";

describe("vaultLink", () => {
  it("scrive il wikilink finché il nome ci sta", () => {
    expect(vaultLink("Libri/Dune.md", { target: "Libri/Dune" })).toBe("[[Libri/Dune]]");
    expect(vaultLink("foto.png", { embed: true })).toBe("![[foto.png]]");
    expect(vaultLink("guida.pdf", { fragment: "page=3" })).toBe("[[guida.pdf#page=3]]");
  });

  it("un nome con un segno del wikilink prende un link Markdown dalla radice", () => {
    expect(vaultLink("Corsi/C #.md", { target: "Corsi/C #" })).toBe("[C #](/Corsi/C%20%23.md)");
    expect(vaultLink("Foto #1.png", { embed: true })).toBe("![Foto #1.png](/Foto%20%231.png)");
    expect(vaultLink("Atti [2026].pdf", { fragment: "page=3" })).toBe("[Atti \\[2026\\].pdf](/Atti%20%5B2026%5D.pdf#page=3)");
  });

  it("tiene l'id di un blocco e codifica un titolo", () => {
    expect(vaultLink("C #.md", { target: "C #", fragment: "^a1b2" })).toBe("[C #](/C%20%23.md#^a1b2)");
    expect(rootLink("C #.md", "Le basi (1)", "Le basi (1)")).toBe("[Le basi (1)](/C%20%23.md#Le%20basi%20%281%29)");
  });

  it("la barra nel nome non apre un'altra cella di tabella", () => {
    expect(vaultLink("a|b.md", { target: "a|b" })).toBe("[a\\|b](/a%7Cb.md)");
  });
});
