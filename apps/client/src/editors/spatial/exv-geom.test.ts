import { describe, expect, it } from "vitest";
import { byId, deleteEls, edgePt, hitEl, indexKey, newElement, snapArrow, touch } from "./exv-geom";
import { EXV_DEFAULT_STYLE } from "./exv-host";
import type { ExvElement } from "./exv-scene";

const box = (id: string, x: number, extra: Record<string, unknown> = {}): ExvElement =>
  ({ id, type: "rectangle", x, y: 0, width: 100, height: 50, ...extra }) as ExvElement;

describe("exv-geom", () => {
  it("una forma si colpisce dentro e vicino al bordo, non lontano", () => {
    const r = box("r", 0);
    expect(hitEl(r, [50, 25], 6)).toBe(true);
    expect(hitEl(r, [-4, 25], 6)).toBe(true);
    expect(hitEl(r, [-20, 25], 6)).toBe(false);
    // con la tolleranza negativa solo l'interno lontano dal bordo
    expect(hitEl(r, [2, 25], -6)).toBe(false);
  });

  it("il punto sul bordo sta fuori dalla forma, verso il bersaglio", () => {
    const p = edgePt(box("r", 0), [300, 25]);
    expect(p[0]).toBeCloseTo(104, 0);
    expect(p[1]).toBeCloseTo(25, 0);
  });

  it("una freccia agganciata va da bordo a bordo", () => {
    const a = { id: "a", type: "arrow", x: 50, y: 25, points: [[0, 0], [250, 0]], startBinding: { elementId: "r1" }, endBinding: { elementId: "r2" } } as ExvElement;
    const els = [box("r1", 0), box("r2", 300), a];
    snapArrow(a, byId(els));
    expect(a["x"]).toBeCloseTo(104, 0);
    const pts = a["points"] as number[][];
    expect(a["x"] as number + pts[pts.length - 1][0]).toBeCloseTo(296, 0);
  });

  it("una freccia fra forme con lo stesso centro, o sulla stessa forma, tiene numeri veri", () => {
    const ends = (points: number[][], s: ExvElement, e: ExvElement): ExvElement => {
      const a = { id: "a", type: "arrow", x: 50, y: 25, points, startBinding: { elementId: s.id }, endBinding: { elementId: e.id } } as ExvElement;
      snapArrow(a, byId([s, e, a]));
      return a;
    };
    for (const type of ["rectangle", "ellipse", "diamond"]) {
      const p = edgePt(box("r", 0, { type }), [50, 25]);
      expect(p.every(Number.isFinite), type).toBe(true);
    }
    const zero = box("z", 50, { y: 25, width: 0, height: 0 });
    const around = box("r", 0);
    const same = ends([[0, 0], [30, 0]], around, box("r2", 0));
    const small = ends([[0, 0], [30, 0]], zero, around);
    const bent = ends([[0, 0], [0, 0], [30, 0]], around, box("r2", 0));
    for (const a of [same, small, bent]) expect((a["points"] as number[][]).flat().concat(a["x"] as number, a["y"] as number).every(Number.isFinite)).toBe(true);
    // I due capi sulla stessa forma: ognuno resta dal suo lato.
    const loop = ends([[-60, 0], [60, 0]], around, around);
    expect(loop["x"]).toBeCloseTo(-4, 0);
  });

  it("eliminare toglie il testo contenuto e stacca le frecce", () => {
    const t = { id: "t", type: "text", x: 10, y: 10, containerId: "r1", text: "x" } as ExvElement;
    const r1 = box("r1", 0, { boundElements: [{ id: "t", type: "text" }, { id: "a", type: "arrow" }] });
    const a = { id: "a", type: "arrow", x: 0, y: 0, points: [[0, 0], [10, 0]], startBinding: { elementId: "r1" } } as ExvElement;
    const els = [r1, t, a];
    const gone = deleteEls(els, byId(els), ["r1"]);
    expect([...gone].sort()).toEqual(["r1", "t"]);
    expect(r1.isDeleted && t.isDeleted).toBe(true);
    expect(a["startBinding"]).toBeNull();
    expect(a.isDeleted).toBeFalsy();
  });

  it("un elemento nuovo ha tutti i campi del formato e un indice dopo l'ultimo", () => {
    const els = [box("r1", 0, { index: "a0" })];
    let n = 0;
    const e = newElement("ellipse", 5, 6, els, EXV_DEFAULT_STYLE, 1000, () => ((n += 0.137) % 1));
    expect(e).toMatchObject({ type: "ellipse", x: 5, y: 6, strokeColor: "#1e1e1e", isDeleted: false, updated: 1000, version: 1 });
    expect(e.id).toMatch(/^[A-Za-z0-9_-]{8}$/);
    expect(String(e["index"]) > "a0").toBe(true);
    expect(indexKey(0) < indexKey(1)).toBe(true);
  });

  it("toccare un elemento ne alza la versione e cambia il nonce", () => {
    const e = box("r", 0, { version: 2, versionNonce: 5 });
    touch(e, 42);
    expect(e["version"]).toBe(3);
    expect(e["versionNonce"]).not.toBe(5);
    expect(e["updated"]).toBe(42);
  });
});
