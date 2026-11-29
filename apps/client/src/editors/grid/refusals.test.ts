// I rifiuti dei fogli col codice del provider (`rifiuti.rs`): si riconosce
// soltanto un codice intero dell'elenco, e ognuno ha la sua frase in italiano
// e in inglese, che nomina ciò che si era scritto.
import { afterEach, describe, expect, it, vi } from "vitest";
import { GRID_REFUSALS, gridRefusalOf, gridRefusalText, sheetOf } from "./refusals";

afterEach(() => {
  vi.restoreAllMocks();
});

const params = (value: Record<string, unknown>) => JSON.stringify(value);

describe("i rifiuti col codice", () => {
  it("riconosce soltanto un codice intero dell'elenco, in un bad_args", () => {
    expect(gridRefusalOf({ kind: "bad_args", message: "grid.reference.unknown_sheet" })).toBe("grid.reference.unknown_sheet");
    expect(gridRefusalOf({ kind: "bad_args", message: "Reference isn't valid." })).toBeNull();
    expect(gridRefusalOf({ kind: "bad_args", message: "grid.reference.unknown_sheet." })).toBeNull();
    expect(gridRefusalOf({ kind: "internal", message: "grid.reference.unknown_sheet" })).toBeNull();
    expect(gridRefusalOf(new Error("grid.find.nothing_found"))).toBeNull();
  });

  it("il foglio si legge senza apici, come lo si scrive", () => {
    expect(sheetOf("Nessuno!A1")).toBe("Nessuno");
    expect(sheetOf("'Foglio di Anna''s'!B2:C3")).toBe("Foglio di Anna's");
  });

  it("ogni codice ha la sua frase, che nomina il riferimento scritto", () => {
    const reference = (value: string) => params({ reference: value });
    expect(gridRefusalText("grid.reference.unknown_sheet", reference("'Foglio 9'!B2"))).toBe(
      "In questa cartella non c'è un foglio «Foglio 9». Controlla il nome scritto prima del «!».",
    );
    expect(gridRefusalText("grid.reference.unknown_name", reference("Totali"))).toMatch(/non c'è un nome definito né una tabella «Totali»/);
    expect(gridRefusalText("grid.reference.out_of_bounds", reference("XFE1"))).toMatch(/^«XFE1» è fuori dal foglio/);
    expect(gridRefusalText("grid.reference.unreadable", reference("B2:"))).toMatch(/^«B2:» non si legge/);
    expect(gridRefusalText("grid.find.nothing_found", params({ what: "zzz" }))).toMatch(/^Nessuna cella contiene «zzz»/);
    const texts = GRID_REFUSALS.map((code) => gridRefusalText(code, reference("A1")));
    expect(new Set(texts).size).toBe(GRID_REFUSALS.length);
    for (const text of texts) expect(text).not.toMatch(/\{|grid\./);
  });

  it("in inglese con la lingua inglese", () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
    expect(gridRefusalText("grid.reference.unknown_sheet", params({ reference: "Nessuno!A1" }))).toBe(
      "This workbook has no sheet named “Nessuno”. Check the name before the “!”.",
    );
    for (const code of GRID_REFUSALS) expect(gridRefusalText(code, params({ reference: "A1", what: "x" }))).not.toMatch(/[àèéìòù«]|\{/);
  });
});
