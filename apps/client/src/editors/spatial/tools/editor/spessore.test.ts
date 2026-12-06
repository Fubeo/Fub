import { describe, expect, it } from "vitest";
import {
  clampWidthPx,
  DEFAULT_MINE_WIDTHS,
  DEFAULT_WIDTH_UNIT,
  formatWidthNumber,
  formatWidthWithUnit,
  nextWidthUnit,
  parseWidthInput,
  pxToUnit,
  unitToPx,
  widthStep,
} from "./spessore";

describe("tools/editor/spessore (Piano 8 T11/T18)", () => {
  it("converte andata e ritorno px, pt e mm con precisione e cicla pt -> px -> mm", () => {
    expect(DEFAULT_WIDTH_UNIT).toEqual({ simple: "px", full: "pt" });
    expect(DEFAULT_MINE_WIDTHS).toEqual([0.5, 1, 2, 4, 8, 16]);
    expect(nextWidthUnit("pt")).toBe("px");
    expect(nextWidthUnit("px")).toBe("mm");
    expect(nextWidthUnit("mm")).toBe("pt");

    for (const unit of ["px", "pt", "mm"] as const) {
      expect(unitToPx(pxToUnit(12, unit), unit)).toBeCloseTo(12, 6);
    }
    expect(pxToUnit(4, "pt")).toBeCloseTo(3, 6);
    expect(pxToUnit(96, "mm")).toBeCloseTo(25.4, 6);
    expect(formatWidthNumber(1.5)).toBe("1,5");
    expect(formatWidthWithUnit(4, "pt")).toBe("3 pt");
  });

  it("applica i passi di svg-v27.js, i limiti 0,01..1000 nell'unità scelta e rifiuta testo non numerico", () => {
    expect(widthStep(0.5)).toBe(0.1);
    expect(widthStep(4)).toBe(0.5);
    expect(widthStep(20)).toBe(1);
    expect(widthStep(120)).toBe(10);
    expect(widthStep(4, true)).toBe(5);

    expect(clampWidthPx(0, "pt")).toBeCloseTo(unitToPx(0.01, "pt"), 3);
    expect(clampWidthPx(99_999, "mm")).toBeCloseTo(unitToPx(1000, "mm"), 3);
    expect(clampWidthPx(0.1, "px", { minPx: 0.25, maxPx: 200 })).toBe(0.25);

    expect(parseWidthInput("2,5")).toBe(2.5);
    expect(parseWidthInput(" 12.75 ")).toBe(12.75);
    expect(parseWidthInput("abc")).toBeNull();
    expect(parseWidthInput("")).toBeNull();
    expect(parseWidthInput("12px")).toBeNull();
  });
});
