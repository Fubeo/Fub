import { describe, expect, it } from "vitest";
import { formatSectionAnchor, parseSectionAnchor, resolveSectionAnchor, type SectionAnchor } from "./section-anchor";

function slice(text: string, anchor: string, near?: number): string | null {
  const parsed = parseSectionAnchor(anchor);
  if (!parsed) throw new Error(`àncora non valida: ${anchor}`);
  const span = resolveSectionAnchor(text, parsed, near);
  return span ? text.slice(span.from, span.to) : null;
}

describe("l'àncora di un tratto", () => {
  it("legge titoli e id come li scrive un link", () => {
    expect(parseSectionAnchor("#Riunione del 4")).toEqual({ kind: "heading", heading: "Riunione del 4" });
    expect(parseSectionAnchor("^abc-1")).toEqual({ kind: "block", id: "abc-1" });
    expect(parseSectionAnchor("#^abc")).toEqual({ kind: "block", id: "abc" });
    expect(parseSectionAnchor("#")).toBeNull();
    expect(parseSectionAnchor("#^a b")).toBeNull();
    const anchors: SectionAnchor[] = [{ kind: "heading", heading: "Titolo" }, { kind: "block", id: "x" }];
    expect(anchors.map(formatSectionAnchor)).toEqual(["#Titolo", "#^x"]);
  });

  it("la sezione va dal titolo al prossimo di livello pari o superiore, senza le righe vuote in coda", () => {
    const text = "# A\n\n## B\n\nUno.\n\n### C\n\nDue.\n\n## D\n\nTre.\n";
    expect(slice(text, "#B")).toBe("## B\n\nUno.\n\n### C\n\nDue.");
    expect(slice(text, "#C")).toBe("### C\n\nDue.");
    expect(slice(text, "#D")).toBe("## D\n\nTre.");
    expect(slice(text, "#Z")).toBeNull();
  });

  it("trova il titolo per slug o per testo, fuori dal codice e dal frontmatter", () => {
    const text = "---\ntitle: x\n---\n```\n# Finto\n```\n## Perché **no**\n\nCorpo.\n";
    expect(slice(text, "#Finto")).toBeNull();
    expect(slice(text, "#perché-no")).toBe("## Perché **no**\n\nCorpo.");
    expect(slice(text, "#Perché no")).toBe("## Perché **no**\n\nCorpo.");
  });

  it("il frontmatter è quello del modello: anche dopo un BOM, e con `---` precise", () => {
    expect(slice("\ufeff---\n# A\n---\n# A\nvero", "#A")).toBe("# A\nvero");
    expect(slice("--- \n# A\nvero\n\n---\n", "#A")).toBe("# A\nvero\n\n---");
  });

  it("i titoli setext e i doppioni, col più vicino a `near`", () => {
    const text = "Titolo\n===\n\nUno.\n\nTitolo\n===\n\nDue.\n";
    expect(slice(text, "#Titolo")).toBe("Titolo\n===\n\nUno.");
    expect(slice(text, "#Titolo", text.indexOf("Due."))).toBe("Titolo\n===\n\nDue.");
    expect(slice(text, "#titolo-1")).toBe("Titolo\n===\n\nDue.");
  });

  it("il blocco di un id in coda e quello di un id su una riga sua", () => {
    const text = "Sopra.\n\nRiga uno\nriga due ^p1\n\n- voce\n- altra ^v2\n\n| a |\n| - |\n\n^t3\n";
    expect(slice(text, "#^p1")).toBe("Riga uno\nriga due ^p1");
    expect(slice(text, "#^v2")).toBe("- altra ^v2");
    expect(slice(text, "#^t3")).toBe("| a |\n| - |\n\n^t3");
    expect(slice(text, "#^P1")).toBe("Riga uno\nriga due ^p1");
    expect(slice(text, "#^zz")).toBeNull();
  });

  it("l'id di una voce prende anche ciò che le sta sotto, come la resa", () => {
    const text = "- prima\n- voce ^v\n  - figlia\n    - nipote\n\n  Un paragrafo suo.\n\n  ```\n  codice\n  ```\n- dopo\n\nFine.\n";
    expect(slice(text, "#^v")).toBe("- voce ^v\n  - figlia\n    - nipote\n\n  Un paragrafo suo.\n\n  ```\n  codice\n  ```");
    expect(slice("- voce\n  seguito ^v\n  - figlia\n- dopo\n", "#^v")).toBe("- voce\n  seguito ^v\n  - figlia");
    expect(slice("10. voce ^v\n    - figlia\n\nFine.\n", "#^v")).toBe("10. voce ^v\n    - figlia");
    // Una figlia prende sé stessa, e un paragrafo della voce solo lui.
    expect(slice("- voce\n  - figlia ^f\n    - nipote\n  - altra\n", "#^f")).toBe("  - figlia ^f\n    - nipote");
    expect(slice("- voce\n\n  suo ^p\n\n  altro\n", "#^p")).toBe("  suo ^p");
  });

  it("due titoli setext attaccati restano due, ognuno con la sua sottolineatura", () => {
    const text = "Uno\n===\nDue\n---\nCorpo ^c\n";
    expect(slice(text, "#Uno")).toBe("Uno\n===\nDue\n---\nCorpo ^c");
    expect(slice(text, "#Due")).toBe("Due\n---\nCorpo ^c");
    // Una riga di trattini sotto la sottolineatura è un filetto, non un titolo.
    expect(slice("Uno\n===\n---\nSotto\n\n## B\n", "#Uno")).toBe("Uno\n===\n---\nSotto\n\n## B");
    // Il blocco sotto un titolo setext non prende il titolo.
    expect(slice(text, "#^c")).toBe("Corpo ^c");
  });

  it("i trattini sotto il seguito di una voce o di una citazione sono un filetto", () => {
    for (const block of [
      "- voce\n  seguito\n---",
      "- voce\nseguito\n---",
      "1. voce\n\n   altro paragrafo\n---",
      "- voce\n  - sotto\n\n  altro paragrafo\n---",
      "> detto\nseguito\n---",
      // Una tabulazione vale fino alla colonna quattro.
      "-\tvoce\n\n    altro paragrafo\n---",
      "1. voce\n\n\taltro paragrafo\n---",
      // Il codice della voce non la chiude, anche attaccato.
      "- voce\n\n  ```\ncodice\n  ```\n\n  altro paragrafo\n---",
      "- voce\n  ```\n  codice\n  ```\n  altro paragrafo\n---",
      // Il seguito meno rientrato di una voce ne fa ancora parte.
      "- voce\nseguito\n\n  altro paragrafo\n---",
    ]) {
      const text = `## A\n\n${block}\n\nFine.\n`;
      expect(slice(text, "#A"), block).toBe(text.trimEnd());
    }
    // Un paragrafo dopo l'elenco, fuori da lui, resta un titolo.
    expect(slice("- voce\n\nTitolo\n---\n\nCorpo.\n", "#Titolo")).toBe("Titolo\n---\n\nCorpo.");
    // Un filetto coi segni staccati non è una voce, e una riga di codice nemmeno.
    expect(slice("* * *\nTitolo\n---\n\nCorpo.\n", "#Titolo")).toBe("Titolo\n---\n\nCorpo.");
    expect(slice("- - -\n\n  Titolo\n---\n\nCorpo.\n", "#Titolo")).toBe("  Titolo\n---\n\nCorpo.");
    expect(slice("```\n- finta\n```\n\n  Titolo\n---\n\nCorpo.\n", "#Titolo")).toBe("  Titolo\n---\n\nCorpo.");
    expect(slice("- voce\n\nTesto.\n\n  Titolo\n---\n\nCorpo.\n", "#Titolo")).toBe("  Titolo\n---\n\nCorpo.");
  });

  it("tre apici con altri apici sulla riga sono codice nel testo, non un recinto", () => {
    const text = "```foo``` nel testo.\n\n## B\n\nCorpo. ^b\n";
    expect(slice(text, "#B")).toBe("## B\n\nCorpo. ^b");
    expect(slice(text, "#^b")).toBe("Corpo. ^b");
    expect(slice("~~~ a`b\n## Finto\n~~~\n", "#Finto")).toBeNull();
  });

  it("l'id su una riga sua dopo un recinto prende quel recinto e basta", () => {
    const two = "```\na\n```\n```\nb\n```\n";
    expect(slice(`${two}\n^c\n`, "#^c")).toBe("```\nb\n```\n\n^c");
    // Attaccato, o staccato da più righe vuote, è lo stesso blocco.
    expect(slice(`${two}^c\n`, "#^c")).toBe("```\nb\n```\n^c");
    expect(slice(`${two}\n\n^c\n`, "#^c")).toBe("```\nb\n```\n\n\n^c");
    // Le proprietà non sono un blocco: l'id resta da solo.
    expect(slice("---\ntipo: x\n---\n\n^c\n", "#^c")).toBe("^c");
    expect(slice("---\ntipo: x\n---\n```\na\n```\n\n^c\n", "#^c")).toBe("```\na\n```\n\n^c");
  });

  it("un id dentro un blocco di codice non è un'àncora", () => {
    expect(slice("```\nx ^c\n```\n", "#^c")).toBeNull();
  });

  it("l'id di un titolo sottolineato prende il titolo intero", () => {
    expect(slice("Prima.\n\nTitolo ^c\n===\n\nDopo.\n", "#^c")).toBe("Titolo ^c\n===");
    expect(slice("Due\nrighe ^c\n---\nDopo.\n", "#^c")).toBe("Due\nrighe ^c\n---");
    // Un titolo con `#` sulla riga dopo non è la sua sottolineatura.
    expect(slice("Testo ^c\n# Titolo\n", "#^c")).toBe("Testo ^c");
  });
});
