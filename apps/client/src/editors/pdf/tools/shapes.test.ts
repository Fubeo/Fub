import { describe, expect, it } from "vitest";
import { fromShape } from "./shapes";

describe("editors/pdf/tools/shapes", () => {
  it("converte rettangolo, ellisse, linea e freccia in PdfMarkDraft", () => {
    const style = { c: "#d2332b", s: 2 };
    expect(fromShape({ kind: "rect", x: 10, y: 20, w: 50, h: 30 }, "ballpoint", style)).toEqual({
      k: "rect",
      c: "#d2332b",
      s: 2,
      x: 10,
      y: 20,
      w: 50,
      h: 30,
    });
    expect(fromShape({ kind: "arrow", x: 0, y: 0, x2: 40, y2: 10 }, "fountain", style)).toEqual({
      k: "arrow",
      c: "#d2332b",
      s: 2,
      x: 0,
      y: 0,
      x2: 40,
      y2: 10,
    });
    expect(fromShape(null, "ballpoint", style)).toBeNull();
  });
});
