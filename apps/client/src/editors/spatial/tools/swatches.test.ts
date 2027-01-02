// I campioni del documento: i nomi che possono avere, e la carta sotto un
// punto.

import { describe, expect, it } from "vitest";
import { doc } from "../scene/test-support";
import { NAME_MAX } from "./naming";
import { freshSwatchName, paperColor, swatchNameProblem, type DocumentSwatch } from "./swatches";
import { open } from "./test-support";

describe("i nomi dei campioni", () => {
  const swatch = (id: string, name: string): DocumentSwatch => ({ id, name, color: "#000000", stop: [0], uses: 0 });
  const SWATCHES = [swatch("ra", "Blu"), swatch("rb", "Blu 2")];

  it("un nome è vuoto, o di un altro campione anche con le maiuscole diverse", () => {
    expect(swatchNameProblem(SWATCHES, "")).toBe("empty");
    expect(swatchNameProblem(SWATCHES, "BLU")).toBe("taken");
    expect(swatchNameProblem(SWATCHES, "blu", "ra")).toBeNull();
    expect(swatchNameProblem(SWATCHES, "Azzurro")).toBeNull();
  });

  it("un nome non è un colore che il campo leggerebbe come tale: un codice, o «nessuno»", () => {
    for (const name of ["#0072b2", "#FFF", "none", "None", "Nessuno"]) expect(swatchNameProblem(SWATCHES, name)).toBe("color");
    // Il nome di un colore sì: nel campo vale prima il campione, che è del
    // disegno; e un cancelletto che non fa un colore anche.
    for (const name of ["red", "Rosso", "#1", "#blu", "Nessuno 2"]) expect(swatchNameProblem(SWATCHES, name)).toBeNull();
  });

  it("il primo nome libero, entro la lunghezza di un nome", () => {
    expect(freshSwatchName(SWATCHES, "Rosso")).toBe("Rosso");
    expect(freshSwatchName(SWATCHES, "  blu ")).toBe("blu 3");
    const long = "a".repeat(NAME_MAX);
    const fresh = freshSwatchName([swatch("ra", long)], long);
    expect(fresh).toBe(`${"a".repeat(NAME_MAX - 2)} 2`);
  });
});

describe("la carta sotto un punto", () => {
  it("è quella della sua tavola; fuori da tutte, la prima", () => {
    const white = '<rect fub:role="paper" fub:board="a" x="0" y="0" width="100" height="100" fill="#ffffff"/>';
    const black = '<rect fub:role="paper" fub:board="b" x="200" y="0" width="100" height="100" fill="#000000"/>';
    const views = '<view id="a" viewBox="0 0 100 100"/><view id="b" viewBox="200 0 100 100"/>';
    const model = open(doc(`${views}${white}${black}`)).engine.model!;
    expect(paperColor(model, [220, 50])).toBe("#000000");
    expect(paperColor(model, [20, 50])).toBe("#ffffff");
    expect(paperColor(model, [150, 50])).toBe("#ffffff");
    expect(paperColor(model)).toBe("#ffffff");
    expect(paperColor(open(doc("")).engine.model!, [1, 1])).toBe("#ffffff");
  });
});
