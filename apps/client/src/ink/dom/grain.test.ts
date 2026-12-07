import { describe, expect, it } from "vitest";
import { GRAIN_SIZE, grainAlphaTable } from "./grain";

describe("ink/dom/grain", () => {
  it("genera una tabella alpha 48x48 deterministica compresa nell'intervallo [140..243]", () => {
    const a = grainAlphaTable();
    const b = grainAlphaTable();
    expect(a.length).toBe(GRAIN_SIZE * GRAIN_SIZE);
    expect(a).toEqual(b);
    let min = 255;
    let max = 0;
    for (const v of a) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    expect(min).toBeGreaterThanOrEqual(140);
    expect(max).toBeLessThanOrEqual(243);
  });
});
