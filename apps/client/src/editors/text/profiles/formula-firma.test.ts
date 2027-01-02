// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { activeCallAtCursor, renderErrorHint, renderSignatureHint, splitSignatureArgs } from "./formula-firma";

describe("la firma della funzione al cursore", () => {
  it("trova la funzione e l'argomento, anche con un nome italiano accentato", () => {
    expect(activeCallAtCursor("=IF(A1>0, ", 10)).toEqual({ name: "IF", argIndex: 1 });
    expect(activeCallAtCursor('=IF(A1="a,b", SUM(B1, B2), ', 27)).toEqual({ name: "IF", argIndex: 2 });
    expect(activeCallAtCursor("=SUM(A1", 7)).toEqual({ name: "SUM", argIndex: 0 });
    expect(activeCallAtCursor("=È.PARI(A1", 10)).toEqual({ name: "È.PARI", argIndex: 0 });
    expect(activeCallAtCursor("ciao", 2)).toBeNull();
  });

  it("i separatori nel nome di un foglio e in una matrice costante non cambiano argomento", () => {
    const at = (formula: string) => activeCallAtCursor(formula, formula.length);
    expect(at("=IF('Entrate, uscite (2025)'!A1, ")).toEqual({ name: "IF", argIndex: 1 });
    expect(at("=IF('L''anno, poi'!A1, B1, ")).toEqual({ name: "IF", argIndex: 2 });
    expect(at("=MATCH(A1, {1,2;3,4}, ")).toEqual({ name: "MATCH", argIndex: 2 });
    expect(at("=MATCH(A1, {1,2")).toEqual({ name: "MATCH", argIndex: 1 });
  });

  it("divide la firma e mette in grassetto l'argomento attivo", () => {
    expect(splitSignatureArgs("IF(test, then, else)")).toEqual({ head: "IF(", args: ["test", "then", "else"], sep: ", ", tail: ")" });
    const shown = renderSignatureHint(document, { signature: "IF(test, then, else)", description: "Sceglie fra due valori" }, 1);
    expect(shown.querySelector(".xl-sig code b")?.textContent).toBe("then");
    expect(shown.querySelector(".xl-sig small")?.textContent).toBe("Sceglie fra due valori");
    // Oltre i puntini l'argomento che si ripete è quello prima di loro.
    for (const index of [1, 2, 7]) {
      expect(renderSignatureHint(document, { signature: "SUM(a, b, …)" }, index).querySelector("b")?.textContent).toBe("b");
    }
    expect(renderErrorHint(document, "Errore formula").querySelector(".xl-err")?.textContent).toBe("Errore formula");
  });
});
