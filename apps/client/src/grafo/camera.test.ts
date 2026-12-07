import { describe, expect, it } from "vitest";
import { fitOf, graphBounds, scaleCameraForWidth, toWorld } from "./camera";
import { lookOf } from "./looks";
import { PRESETS, worldMake } from "./sim";

describe("grafo/camera", () => {
  it("graphBounds, fitOf, toWorld e scaleCameraForWidth sono coerenti", () => {
    const w = worldMake(2, 0);
    w.x[0] = -100;
    w.y[0] = -50;
    w.r[0] = 6;
    w.x[1] = 100;
    w.y[1] = 50;
    w.r[1] = 6;
    const conf = {
      v: 3 as const,
      physics: PRESETS.organico(),
      graphics: lookOf("organico"),
      preset: "organico" as const,
      base: "organico" as const,
      nodeStyle: "cerchi" as const,
    };
    const b = graphBounds({ w, conf });
    expect(b[0]).toBe(-106);
    expect(b[2]).toBe(106);

    const cam = fitOf(b, 800, 600);
    expect(cam.x).toBeCloseTo(0, 5);
    expect(cam.k).toBeGreaterThanOrEqual(0.02);
    expect(cam.k).toBeLessThanOrEqual(1.5);

    const [wx, wy] = toWorld(cam, 800, 600, 400, 300);
    expect(wx).toBeCloseTo(cam.x, 5);
    expect(wy).toBeCloseTo(cam.y, 5);

    const scaled = scaleCameraForWidth(cam, 800, 400);
    expect(scaled.k).toBeCloseTo(cam.k * 0.5, 5);
  });
});
