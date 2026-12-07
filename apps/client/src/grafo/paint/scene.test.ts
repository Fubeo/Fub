import { describe, expect, it } from "vitest";
import { worldMake } from "../sim";
import { centre, hlSync, matchSet, nearSync } from "./scene";
import type { PathLayer } from "./types";

describe("grafo/paint/scene", () => {
  it("centre sceglie hover, poi focus, poi sel", () => {
    expect(centre({ hover: 2, focus: 1, sel: 0 })).toBe(2);
    expect(centre({ hover: -1, focus: 1, sel: 0 })).toBe(1);
    expect(centre({ hover: -1, focus: -1, sel: 0 })).toBe(0);
    expect(centre({ hover: -1, focus: -1, sel: -1 })).toBe(-1);
  });

  it("hlSync e nearSync accendono centro e vicini", () => {
    const w = worldMake(3, 1);
    w.ea[0] = 0;
    w.eb[0] = 1;
    const sc = {
      hover: 0,
      focus: -1,
      sel: -1,
      hl: [{ i: 2, v: 0.5, to: 1 }],
      near: new Map<number, number>(),
      w,
      adjO: new Int32Array([0, 1, 2, 2]),
      adjE: new Int32Array([0, 0]),
    };
    hlSync(sc);
    expect(sc.hl.find((h) => h.i === 2)?.to).toBe(0);
    expect(sc.hl.find((h) => h.i === 0)?.to).toBe(1);

    sc.hl.find((h) => h.i === 0)!.v = 0.8;
    nearSync(sc);
    expect(sc.near.get(0)).toBe(0.8);
    expect(sc.near.get(1)).toBe(0.8);
    expect(sc.near.get(2)).toBe(0.5);
  });

  it("matchSet filtra per testo, gruppo e strada", () => {
    const meta = [
      { id: "a.md", t: "Pane", kind: "note" as const, g: 0, deg: 1 },
      { id: "b.md", t: "Vino", kind: "note" as const, g: 1, deg: 1 },
    ];
    expect(matchSet({ q: "", only: null, meta })).toBeNull();
    expect(matchSet({ q: "pan", only: null, meta })).toEqual(new Set([0]));
    expect(matchSet({ q: "", only: 1, meta })).toEqual(new Set([1]));

    const fakePath: PathLayer = {
      frame: false,
      ix: () => ({ ix: [0, 1], set: new Set([0, 1]), end: new Set([0, 1]), edges: [], ok: true }),
      bounds: () => [0, 0, 1, 1],
      draw: () => false,
      rings: () => {},
    };
    expect(matchSet({ q: "pan", only: null, meta }, fakePath)).toEqual(new Set([0, 1]));
  });
});
