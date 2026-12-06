import { describe, expect, it } from "vitest";
import { worldMake } from "../sim";
import { EG, edgeGeom } from "./edges";

describe("grafo/paint/edges", () => {
  it("edgeGeom rende 0 se i dischi sono troppo vicini", () => {
    const w = worldMake(2, 1);
    w.ea[0] = 0;
    w.eb[0] = 1;
    const len = edgeGeom(
      { w, sx: new Float32Array([0, 10]), sy: new Float32Array([0, 0]), rr: new Float32Array([6, 6]) },
      0,
      0.5,
      0,
      2.5,
    );
    expect(len).toBe(0);
  });

  it("la curva piega a sinistra di chi va e termina a pad dal disco d'arrivo", () => {
    const w = worldMake(2, 2);
    w.ea[0] = 0;
    w.eb[0] = 1;
    w.ea[1] = 1;
    w.eb[1] = 0;
    const sc = { w, sx: new Float32Array([0, 200]), sy: new Float32Array([0, 0]), rr: new Float32Array([6, 6]) };

    const len0 = edgeGeom(sc, 0, 1, 0, 5);
    expect(len0).toBe(200);
    const cy0 = EG[3]!;
    const distEnd0 = Math.hypot(200 - EG[4]!, 0 - EG[5]!);
    expect(distEnd0).toBeCloseTo(6 + 5, 5);

    const len1 = edgeGeom(sc, 1, 1, 0, 5);
    expect(len1).toBe(200);
    const cy1 = EG[3]!;
    expect(cy0).toBeGreaterThan(0);
    expect(cy1).toBeCloseTo(-cy0, 5);
  });
});
