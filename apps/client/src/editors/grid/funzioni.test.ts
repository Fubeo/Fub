import { afterEach, describe, expect, it, vi } from "vitest";
import { functionLabel, functionSignature, isKnownFunction, unknownFunction } from "./funzioni";

describe("il nome di una funzione nella lingua dell'interfaccia", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("in italiano è quello di Excel in italiano, con la firma a punti e virgola", () => {
    vi.stubGlobal("navigator", { language: "it-IT" });
    expect(functionLabel("SUM")).toBe("SOMMA");
    expect(functionSignature("SUM(number1, [number2], …)", "SUM")).toBe("SOMMA(number1; [number2]; …)");
    // Il nome del file resta il suo, quando è lui che si sta scrivendo.
    expect(functionSignature("SUM(number1, …)", "SUM", "SUM")).toBe("SUM(number1; …)");
    // Senza un nome italiano resta quello del motore.
    expect(functionLabel("ZZZ")).toBe("ZZZ");
  });

  it("in inglese è quello del file", () => {
    vi.stubGlobal("navigator", { language: "en-US" });
    expect(functionLabel("SUM")).toBe("SUM");
    expect(functionSignature("SUM(number1, …)", "SUM")).toBe("SUM(number1, …)");
  });
});

describe("il nome giusto per una formula con #NAME?", () => {
  it("riconosce le funzioni del motore e i loro nomi italiani", () => {
    expect(isKnownFunction("AVERAGE")).toBe(true);
    expect(isKnownFunction("media")).toBe(true);
    expect(isKnownFunction("CONTA.SE")).toBe(true);
    expect(isKnownFunction("_xlfn.XLOOKUP")).toBe(true);
    expect(isKnownFunction("MEDIAA")).toBe(false);
  });

  it("suggerisce il nome vicino, italiano o inglese", () => {
    expect(unknownFunction("=MEDIAA(B1:B3)")).toEqual({ name: "MEDIAA", suggestion: "MEDIA" });
    expect(unknownFunction("=SUM(A1)+AVERGAE(B1:B3)")).toEqual({ name: "AVERGAE", suggestion: "AVERAGE" });
    expect(unknownFunction("=somam(A1:A3)")).toEqual({ name: "somam", suggestion: "SOMMA" });
  });

  it("dice il nome anche quando non ce n'è uno vicino", () => {
    expect(unknownFunction("=QUALCOSA(A1)")).toEqual({ name: "QUALCOSA", suggestion: null });
  });

  it("non guarda dentro i testi né i nomi di foglio, né le formule giuste", () => {
    expect(unknownFunction('=SE(A1>0;"MEDIAA(x)";"no")')).toBeNull();
    expect(unknownFunction("='Foglio MEDIAA('!A1")).toBeNull();
    expect(unknownFunction("=AVERAGE(A1:A3)")).toBeNull();
    expect(unknownFunction("MEDIAA(A1)")).toBeNull();
  });
});
