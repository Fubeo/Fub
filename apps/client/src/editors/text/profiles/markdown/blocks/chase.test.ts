import { describe, expect, it } from "vitest";
import { arrived, chase, FRAME_60_MS, REST_MS, TILT_MAX, type Chase } from "./chase";

const start = (): Chase => ({ tx: 100, ty: 200, cx: 0, cy: 0, tilt: 0 });

describe("il passo del blocco in mano", () => {
  it("un fotogramma a 60 Hz e due a 120 Hz lo portano allo stesso punto", () => {
    const slow = start();
    chase(slow, FRAME_60_MS);
    const fast = start();
    chase(fast, FRAME_60_MS / 2);
    chase(fast, FRAME_60_MS / 2);
    expect(slow.cy / slow.ty).toBeCloseTo(0.72, 6);
    expect(fast.cx).toBeCloseTo(slow.cx, 6);
    expect(fast.cy).toBeCloseTo(slow.cy, 6);
  });

  it("dopo un fotogramma perso recupera il tempo, non resta indietro", () => {
    const steady = start();
    chase(steady);
    chase(steady);
    const late = start();
    chase(late, 2 * FRAME_60_MS);
    expect(late.cy).toBeCloseTo(steady.cy, 6);
  });

  it("corre di lato inclinandosi entro il limite, e arrivato si posa dritto", () => {
    const at = start();
    chase(at);
    expect(at.tilt).toBeGreaterThan(0);
    expect(at.tilt).toBeLessThanOrEqual(TILT_MAX);
    for (let n = 0; n < 200; n += 1) chase(at);
    expect(at).toEqual({ tx: 100, ty: 200, cx: 100, cy: 200, tilt: 0 });
  });

  it("arrivato, il ciclo si spegne solo dopo una pausa da fermo, non al primo passo che arriva", () => {
    // Fotogrammi lunghi (macchina lenta): un passo solo arriva sul puntatore.
    const at = { ...start(), cx: 100, cy: 200, rest: 0 };
    expect(arrived(at, 50), "fermo da 50 ms").toBe(false);
    expect(arrived(at, 50), "fermo da 100 ms").toBe(false);
    at.tx = 101;
    expect(arrived(at, 50), "il puntatore si muove: si riparte da zero").toBe(false);
    expect(at.rest).toBe(0);
    at.cx = 101;
    let left = REST_MS;
    while (!arrived(at, 20)) left -= 20;
    expect(left).toBeLessThanOrEqual(20);
  });
});
