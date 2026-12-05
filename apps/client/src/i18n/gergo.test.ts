import { describe, expect, it } from "vitest";
import { IT } from "./catalog";
import { GERGO, GERGO_AMMESSO, gergoIn } from "./gergo";

describe("il gergo del codice", () => {
  it("non arriva nei testi italiani", () => {
    const found = Object.entries(IT)
      .filter(([key]) => !(key in GERGO_AMMESSO))
      .flatMap(([key, text]) => gergoIn(text).map((voce) => `${key}: «${text}» → ${voce.invece}`));
    expect(found).toEqual([]);
  });

  it("ogni eccezione nomina una frase che c'è e che dice ancora la parola", () => {
    const catalog: Readonly<Record<string, string>> = IT;
    for (const key of Object.keys(GERGO_AMMESSO)) {
      expect(catalog[key], key).toBeDefined();
      expect(gergoIn(catalog[key]!), key).not.toEqual([]);
    }
  });

  it("le parole di Markdown e di Obsidian si riconoscono, i nomi fra segnaposto no", () => {
    expect(gergoIn("Nessun heading.")).toHaveLength(1);
    expect(gergoIn("Nessun backlink.")).toHaveLength(1);
    expect(gergoIn("embed ricorsivo")).toHaveLength(1);
    expect(gergoIn("Con le proprietà (frontmatter)")).toHaveLength(1);
    expect(gergoIn("Spiega query")).toHaveLength(1);
    expect(gergoIn("Dai plugin")).toHaveLength(1);
    expect(gergoIn("si mostra nel file manager")).toHaveLength(1);
    expect(gergoIn("Valore: undefined")).toHaveLength(1);
    expect(gergoIn("Nessun titolo {heading} per {query}")).toEqual([]);
    expect(gergoIn("Nessun collegamento entrante.")).toEqual([]);
  });

  it("ogni voce del glossario si riconosce, e i segnaposto restano fuori", () => {
    expect(gergoIn("Ripristina uno snapshot")).toEqual([GERGO[1]]);
    expect(gergoIn("Rendering del diagramma")).toHaveLength(1);
    expect(gergoIn("Revisione r12 del file")).toHaveLength(1);
    expect(gergoIn("un id per riga (vuoto = tutto il vault)")).toHaveLength(1);
    expect(gergoIn("La vista «{view}» non si apre")).toEqual([]);
    expect(gergoIn("Una recensione, un'anteprima")).toEqual([]);
    expect(gergoIn("Nuova nota da template")).toHaveLength(1);
    expect(gergoIn("Il modello «{template}» non c'è")).toEqual([]);
  });
});
