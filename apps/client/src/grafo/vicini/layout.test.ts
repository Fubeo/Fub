import { describe, expect, it } from "vitest";
import { layoutRings } from "./layout";
import type { Walk } from "./walk";

const idTitle = (id: string) => id.replace(/\.md$/, "");

function makeWalk(entries: [string, number][], via: [string, string][] = []): Walk {
  const seed = entries[0]![0];
  return {
    seed,
    depth: 2,
    dir: "both",
    d: new Map(entries),
    via: new Map(via),
    edges: [],
    total: entries.length - 1,
    groups: new Map(),
  };
}

describe("grafo/vicini/layout", () => {
  it("un seme e tre vicini a un salto: ellisse 0.74, primo in alto, ordine alfabetico", () => {
    const w = makeWalk(
      [["S.md", 0], ["Zeta.md", 1], ["Alfa.md", 1], ["Beta.md", 1]],
      [["Zeta.md", "S.md"], ["Alfa.md", "S.md"], ["Beta.md", "S.md"]],
    );
    const out = layoutRings(w, 300, 400, idTitle);
    expect(out.D).toBe(1);
    expect(out.radii).toHaveLength(1);
    const [rx, ry] = out.radii[0]!;
    expect(rx).toBeCloseTo((150 - 34) * 0.74, 5);
    expect(ry).toBeCloseTo(Math.min(200 - 30, (150 - 34) * 1.45) * 0.74, 5);
    // Alfa è il primo: a mezzogiorno (cx, cy - ry)
    const [ax, ay] = out.pos.get("Alfa.md")!;
    expect(ax).toBeCloseTo(out.cx, 5);
    expect(ay).toBeCloseTo(out.cy - ry, 5);
  });

  it("con due salti i figli stanno vicini all'angolo del proprio genitore", () => {
    const w = makeWalk(
      [
        ["S.md", 0],
        ["A.md", 1],
        ["B.md", 1],
        ["C.md", 1],
        ["A1.md", 2],
        ["B1.md", 2],
        ["C1.md", 2],
      ],
      [
        ["A.md", "S.md"],
        ["B.md", "S.md"],
        ["C.md", "S.md"],
        ["A1.md", "A.md"],
        ["B1.md", "B.md"],
        ["C1.md", "C.md"],
      ],
    );
    const out = layoutRings(w, 300, 400, idTitle);
    expect(out.D).toBe(2);
    const angOf = (id: string, rx: number, ry: number) => {
      const [x, y] = out.pos.get(id)!;
      return Math.atan2((y - out.cy) / ry, (x - out.cx) / rx);
    };
    const [rx1, ry1] = out.radii[0]!;
    const [rx2, ry2] = out.radii[1]!;
    const diff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    for (const [child, parent] of [["A1.md", "A.md"], ["B1.md", "B.md"], ["C1.md", "C.md"]] as const) {
      expect(diff(angOf(child, rx2, ry2), angOf(parent, rx1, ry1))).toBeLessThan(0.01);
    }
  });

  it("riquadro stretto: i raggi non scendono sotto 40 (scalati per f)", () => {
    const w = makeWalk([["S.md", 0], ["A.md", 1]], [["A.md", "S.md"]]);
    const out = layoutRings(w, 60, 60, idTitle);
    expect(out.radii[0]![0]).toBeCloseTo(40 * 0.74, 5);
    expect(out.radii[0]![1]).toBeCloseTo(40 * 0.74, 5);
  });

  it("walk col seme solo: seme al centro, D=0, radii vuoto", () => {
    const w = makeWalk([["S.md", 0]]);
    const out = layoutRings(w, 200, 300, idTitle);
    expect(out.D).toBe(0);
    expect(out.radii).toEqual([]);
    expect(out.pos.get("S.md")).toEqual([100, 150]);
  });
});
