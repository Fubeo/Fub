// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import {
  activeCallAtCursor,
  closeOpenParens,
  createFormulaAidSession,
  renderErrorHint,
  renderSignatureHint,
  splitSignatureArgs,
  type FormulaFunctionSpec,
} from "./formula-aiuti";

const SAMPLE_FNS: readonly FormulaFunctionSpec[] = [
  { name: "IF", category: "Logic", signature: "IF(test, then, else)", description: "Sceglie fra due valori" },
  { name: "SUM", category: "Math", signature: "SUM(a, b, ...)", description: "Somma i numeri" },
];

describe("editors/grid/formula-aiuti (Piano 7 T39)", () => {
  it("chiude le parentesi aperte ignorando le stringhe e trova funzione e argomento al cursore", () => {
    expect(closeOpenParens("=SUM(A1:A5")).toBe("=SUM(A1:A5)");
    expect(closeOpenParens('=IF(A1="(", SUM(B1:B3')).toBe('=IF(A1="(", SUM(B1:B3))');
    expect(closeOpenParens("testo (aperto")).toBe("testo (aperto");

    expect(activeCallAtCursor("=IF(A1>0, ", 10)).toEqual({ name: "IF", argIndex: 1 });
    expect(activeCallAtCursor('=IF(A1="a,b", SUM(B1, B2), ', 27)).toEqual({ name: "IF", argIndex: 2 });
    expect(activeCallAtCursor("=SUM(A1", 7)).toEqual({ name: "SUM", argIndex: 0 });
    expect(activeCallAtCursor("ciao", 2)).toBeNull();

    expect(splitSignatureArgs("IF(test, then, else)")).toEqual({
      head: "IF(",
      args: ["test", "then", "else"],
      sep: ", ",
      tail: ")",
    });

    const sigEl = renderSignatureHint(document, SAMPLE_FNS[0]!, 1);
    expect(sigEl.querySelector(".xl-sig code b")?.textContent).toBe("then");
    expect(sigEl.querySelector(".xl-sig small")?.textContent).toBe("Sceglie fra due valori");

    const errEl = renderErrorHint(document, "Errore formula");
    expect(errEl.querySelector(".xl-err")?.textContent).toBe("Errore formula");
  });

  it("memorizza le funzioni una volta sola (riprova solo se fallisce) e valida alla conferma con timeout e scarto vecchie risposte", async () => {
    let failFirst = true;
    const loadFunctions = vi.fn(async () => {
      if (failFirst) {
        failFirst = false;
        throw new Error("boom");
      }
      return SAMPLE_FNS;
    });

    let current = "=BAD(";
    const evaluateFormula = vi.fn(async (formula: string) => {
      if (formula.startsWith("=BAD")) return { ok: false };
      return { ok: true };
    });

    const session = createFormulaAidSession({ loadFunctions, evaluateFormula, timeoutMs: 50 });

    // Prima lettura fallisce -> la seconda riprova, la terza usa la cache
    await expect(session.getFunctions()).rejects.toThrow("boom");
    expect(await session.getFunctions()).toEqual(SAMPLE_FNS);
    expect(await session.getFunctions()).toEqual(SAMPLE_FNS);
    expect(loadFunctions).toHaveBeenCalledTimes(2);

    // Formula non valida blocca la conferma con parentesi già chiuse
    const bad = await session.validateOnCommit("=BAD(", "A1", () => current);
    expect(bad.allowCommit).toBe(false);
    expect(bad.formula).toBe("=BAD()");
    expect(bad.error).toBeTruthy();

    // Formula valida passa
    current = "=SUM(A1:A3";
    const ok = await session.validateOnCommit("=SUM(A1:A3", "A1", () => current);
    expect(ok).toEqual({ allowCommit: true, formula: "=SUM(A1:A3)", error: null });

    // Timeout o errore di evaluate lascia comunque confermare (bozza mai persa)
    const slowSession = createFormulaAidSession({
      loadFunctions,
      evaluateFormula: () => new Promise(() => {}),
      timeoutMs: 15,
    });
    const timed = await slowSession.validateOnCommit("=SUM(1,2)", "A1", () => "=SUM(1,2)");
    expect(timed.allowCommit).toBe(true);
  });
});
