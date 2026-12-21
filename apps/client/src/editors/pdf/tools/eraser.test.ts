import { describe, expect, it } from "vitest";
import { StrokeGuide } from "../../canvas/ink-shapes";
import { hit } from "../annotations";

describe("editors/pdf/tools/eraser e heldLine", () => {
  it("colpisce un tratto o una forma entro la tolleranza e ignora punti lontani", () => {
    const stroke = { id: "s1", k: "pen" as const, c: "#1c1f1e", s: 2, pts: [10, 10, 100, 10] };
    expect(hit(stroke, 50, 14, 7)).toBe(true);
    expect(hit(stroke, 50, 35, 7)).toBe(false);

    const rect = { id: "r1", k: "rect" as const, c: "#d2332b", s: 2, x: 20, y: 20, w: 40, h: 30 };
    // Un rettangolo si prende dal bordo: dentro si può cancellare ciò che contiene.
    expect(hit(rect, 22, 35, 5)).toBe(true);
    expect(hit(rect, 40, 35, 5)).toBe(false);
    expect(hit(rect, 120, 120, 5)).toBe(false);
  });

  it("StrokeGuide con heldLine=true trasforma un tratto dell'evidenziatore in linea dritta, e senza heldLine resta invariato", () => {
    const withoutFlag = new StrokeGuide({
      pointer: "mouse",
      tool: "highlighter",
      size: 12,
      zoom: 1,
      ruler: null,
      continued: false,
      shift: () => false,
    });
    withoutFlag.add([
      { x: 0, y: 0, p: 0.5, t: 0 },
      { x: 100, y: 4, p: 0.5, t: 100 },
    ]);
    expect(withoutFlag.hold()).toBe(false);

    const withFlag = new StrokeGuide({
      pointer: "mouse",
      tool: "highlighter",
      size: 12,
      zoom: 1,
      ruler: null,
      continued: false,
      shift: () => false,
      heldLine: true,
    });
    withFlag.add([
      { x: 0, y: 0, p: 0.5, t: 0 },
      { x: 100, y: 4, p: 0.5, t: 100 },
    ]);
    expect(withFlag.hold()).toBe(true);
    expect(withFlag.shapeNow()?.kind).toBe("line");
  });
});
