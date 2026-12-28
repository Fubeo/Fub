// Come si legge un numero scritto in un campo, ai margini della grammatica. Le
// operazioni e le unità le prova `editors/spatial/tools/quantity.test.ts`.
import { describe, expect, it } from "vitest";
import { evaluate, type Measure } from "./quantity";

const mm: Measure = { units: { mm: 1 }, current: 80, relative: true };

describe("un numero scritto male", () => {
  it("un'unità col nome di una proprietà degli oggetti non è un'unità", () => {
    expect(evaluate("10constructor", mm)).toEqual({ problem: "unit" });
    expect(evaluate("10 valueof", mm)).toEqual({ problem: "unit" });
  });

  it("troppi segni o troppe parentesi sono una scrittura sbagliata, non un guasto", () => {
    expect(evaluate(`${"-".repeat(200_000)}1`, mm)).toEqual({ problem: "syntax" });
    expect(evaluate("(".repeat(200_000), mm)).toEqual({ problem: "syntax" });
  });

  it("le operazioni in fila non contano come annidate", () => {
    expect(evaluate(Array(500).fill("1").join("+"), mm)).toEqual({ value: 500 });
    expect(evaluate("((((1))))", mm)).toEqual({ value: 1 });
  });
});
