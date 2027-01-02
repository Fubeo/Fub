// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { closeOpenParens, createFormulaAidSession, fileDecimals, type FormulaFunctionSpec } from "./formula-aiuti";

const SAMPLE_FNS: readonly FormulaFunctionSpec[] = [
  { name: "IF", category: "Logic", signature: "IF(test, then, else)", description: "Sceglie fra due valori" },
];

describe("editors/grid/formula-aiuti (Piano 7 T39)", () => {
  it("chiude le parentesi aperte ignorando le stringhe", () => {
    expect(closeOpenParens("=SUM(A1:A5")).toBe("=SUM(A1:A5)");
    expect(closeOpenParens('=IF(A1="(", SUM(B1:B3')).toBe('=IF(A1="(", SUM(B1:B3))');
    expect(closeOpenParens("testo (aperto")).toBe("testo (aperto");
    // Una parentesi nel nome di un foglio non è della formula.
    expect(closeOpenParens("='Spese (2026'!A1")).toBe("='Spese (2026'!A1");
    expect(closeOpenParens("=SUM('Spese (l''anno)'!A1:A3")).toBe("=SUM('Spese (l''anno)'!A1:A3)");
    expect(closeOpenParens(`=IF(A1="l'(",'a"b'!B1`)).toBe(`=IF(A1="l'(",'a"b'!B1)`);
    // Fra parentesi quadre l'apostrofo protegge il segno dopo, e non apre un nome.
    expect(closeOpenParens("=SUM(T[a'#b]")).toBe("=SUM(T[a'#b])");
    expect(closeOpenParens(`=SUM(T[[#Data],[l'']'[ (x "]]`)).toBe(`=SUM(T[[#Data],[l'']'[ (x "]])`);
    for (const whole of ["=SUM(T[a'#b])", `=SUM(T[(x "y])+LEN("(")`]) expect(closeOpenParens(whole)).toBe(whole);
    expect(closeOpenParens("=SUM(T[a'#b];MAX(A1:A3")).toBe("=SUM(T[a'#b];MAX(A1:A3))");
    expect(closeOpenParens("=SUM('[Conti (1].xlsx]Uno'!A1")).toBe("=SUM('[Conti (1].xlsx]Uno'!A1)");
  });

  it("la virgola decimale diventa il punto dove non può separare argomenti", () => {
    const file = (formula: string) => fileDecimals(formula, ",").formula;
    expect(file("=A1*1,22")).toBe("=A1*1.22");
    expect(file("=(A1+0,5)*2,5E-3")).toBe("=(A1+0.5)*2.5E-3");
    expect(file("=SUM(A1:A3)*1,5&\"1,5\"")).toBe("=SUM(A1:A3)*1.5&\"1,5\"");
    expect(file("=ROUND((A1*1,5);2)")).toBe("=ROUND((A1*1.5);2)");
    // Fra gli argomenti, in una matrice, in un nome e dopo un riferimento resta.
    for (const same of ["=SUM(1,5)", "=SUM (1,5)", "={1,5;2,5}", "='1,5'!A1", "=T[1,5]", "=A1,5", "=1,5,2"]) expect(file(same)).toBe(same);
    expect(fileDecimals("=A1*1,22", ".").formula).toBe("=A1*1,22");
    expect(file("1,5")).toBe("1,5");
  });

  it("la formula provata ed entrata ha i decimali del file, e un decimale fra gli argomenti si spiega", async () => {
    const evaluateFormula = vi.fn(async (formula: string) => ({ ok: !formula.includes(";") }));
    const session = createFormulaAidSession({ loadFunctions: async () => SAMPLE_FNS, evaluateFormula });
    expect(await session.validateOnCommit("=B2*1,22", "A1", ",")).toEqual({ allowCommit: true, formula: "=B2*1.22", error: null });
    expect(evaluateFormula).toHaveBeenCalledWith("=B2*1.22", "A1");
    expect((await session.validateOnCommit("=SE(A1>0;1,5;2)", "A1", ",")).error).toContain("come 1.5");
  });

  it("legge le funzioni una volta sola, e riprova solo se la lettura fallisce", async () => {
    const loadFunctions = vi.fn(async () => SAMPLE_FNS).mockRejectedValueOnce(new Error("boom"));
    const session = createFormulaAidSession({ loadFunctions, evaluateFormula: async () => ({ ok: true }) });
    await expect(session.getFunctions()).rejects.toThrow("boom");
    expect(await Promise.all([session.getFunctions(), session.getFunctions()])).toEqual([SAMPLE_FNS, SAMPLE_FNS]);
    expect(await session.getFunctions()).toEqual(SAMPLE_FNS);
    expect(loadFunctions).toHaveBeenCalledTimes(2);
  });

  it("solo un rifiuto del motore ferma la conferma, e l'errore nomina il separatore di chi scrive", async () => {
    const evaluateFormula = vi.fn(async (formula: string) => ({ ok: !formula.startsWith("=BAD") }));
    const session = createFormulaAidSession({ loadFunctions: async () => SAMPLE_FNS, evaluateFormula });
    expect(await session.validateOnCommit("=SUM(A1:A3", "B2", ",")).toEqual({ allowCommit: true, formula: "=SUM(A1:A3)", error: null });
    expect(evaluateFormula).toHaveBeenCalledWith("=SUM(A1:A3)", "B2");
    const refused = async (formula: string, decimal: "." | ",") => (await session.validateOnCommit(formula, "A1", decimal)).error;
    expect(await refused("=BAD(", ",")).toContain("punto e virgola");
    expect(await refused("=BAD(1;2", ".")).toContain("punto e virgola");
    expect(await refused("=BAD(1,2", ",")).toContain("da una virgola");
    expect(await refused("=BAD(", ".")).toContain("da una virgola");
  });

  it("un motore lento o guasto non tiene in ostaggio la bozza", async () => {
    for (const evaluateFormula of [() => new Promise<never>(() => {}), () => Promise.reject(new Error("giù"))]) {
      const session = createFormulaAidSession({ loadFunctions: async () => SAMPLE_FNS, evaluateFormula, timeoutMs: 15 });
      expect((await session.validateOnCommit("=SUM(1,2)", "A1", ".")).allowCommit).toBe(true);
    }
  });
});
