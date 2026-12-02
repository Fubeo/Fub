import { describe, expect, it } from "vitest";
import { isKnownFunction, unknownFunction } from "./funzioni";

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
