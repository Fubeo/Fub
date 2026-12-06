import { describe, expect, it } from "vitest";
import {
  SVR_DIRS,
  SVR_G,
  svrAngIn,
  svrClampCenter,
  svrDonut,
  svrDot,
  svrPos,
  svrTile,
  svrWhere,
} from "./radial-forma";

describe("tools/radial-forma (Piano 8 T17)", () => {
  it("mantiene le costanti SVR_G e i tracciati identici cifra per cifra al prototipo svg-v28.js", () => {
    expect(SVR_G).toEqual({
      hub: 22,
      r0: 27,
      r1: 84,
      r2: 90,
      r3: 116,
      ic: 55.5,
      oc: 103,
      lift: 3,
      stepL: 12.4,
      stepR: 14,
      sp: 4,
    });
    expect(SVR_DIRS.map(svrWhere)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);

    // 0° in alto (0, -r), 90° a destra (r, 0).
    expect(svrPos(0, 100)[0]).toBeCloseTo(0, 6);
    expect(svrPos(0, 100)[1]).toBeCloseTo(-100, 6);
    expect(svrPos(90, 100)[0]).toBeCloseTo(100, 6);
    expect(svrPos(90, 100)[1]).toBeCloseTo(0, 6);

    // Anello exact string match con svg-v28.js:435.
    expect(svrDonut(27, 84)).toBe(
      "M84 0A84 84 0 1 1 -84 0A84 84 0 1 1 84 0ZM27 0A27 27 0 1 0 -27 0A27 27 0 1 0 27 0Z",
    );

    // Spicchio Nord (-22.5° .. +22.5°): identico cifra per cifra a svg-v28.js.
    const tileN = svrTile(SVR_G.r0, SVR_G.r1, -22.5, 22.5, 2.4, 8, 5);
    expect(tileN).toBe(
      "M-10.91 -29.46L-27.76 -70.16A8 8 0 0 1 -22.51 -80.93A84 84 0 0 1 22.51 -80.93A8 8 0 0 1 27.76 -70.16L10.91 -29.46A5 5 0 0 1 5.3 -26.47A27 27 0 0 0 -5.3 -26.47A5 5 0 0 1 -10.91 -29.46Z",
    );
  });

  it("gestisce angoli oltre 0/360, pallini di spessore e clamping dentro la vista", () => {
    expect(svrAngIn(0, -22.5, 22.5)).toBe(true);
    expect(svrAngIn(350, -22.5, 22.5)).toBe(true);
    expect(svrAngIn(40, -22.5, 22.5)).toBe(false);

    expect(svrDot(1)).toBeCloseTo(5.1, 6);
    expect(svrDot(100)).toBe(13);

    expect(svrClampCenter(20, 20, 800, 600)).toEqual([130, 165]);
    expect(svrClampCenter(790, 590, 800, 600)).toEqual([670, 475]);
    expect(svrClampCenter(50, 50, 240, 260)).toEqual([120, 130]);
  });
});
