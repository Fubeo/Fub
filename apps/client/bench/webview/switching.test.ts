// Il valore dello scenario S2 dai suoi giri (`s2Values` in `switching.mjs`):
// il p95 del cambio di nota è la mediana dei giri, così un giro con un
// fotogramma lungo del runner non fa cadere la soglia (#601), mentre un
// cambio di nota più lento in ogni giro sì.
import { describe, expect, it } from "vitest";

import { S2_ROUNDS, S2_SWITCHES, s2NoteNumber, s2Summary, s2Values } from "./switching.mjs";
import budgets from "./budgets.json";

const round = (p95: number, count = 20) => ({ count, p95 });
const ci: Record<string, number> = budgets.ci;

describe("il valore di S2 dai giri", () => {
  it("fa un numero dispari di giri di venti passaggi", () => {
    expect(S2_ROUNDS).toBeGreaterThanOrEqual(3);
    expect(S2_ROUNDS % 2).toBe(1);
    expect(S2_SWITCHES).toBe(20);
  });

  it("non apre mai la stessa nota due volte, nemmeno in due giri", () => {
    const seen = new Set<number>();
    for (let r = 0; r < S2_ROUNDS; r++) {
      for (let i = 0; i < S2_SWITCHES; i++) {
        const n = s2NoteNumber(r, i);
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(10_000);
        seen.add(n);
      }
    }
    expect(seen.size).toBe(S2_ROUNDS * S2_SWITCHES);
    // Il primo giro apre le note di sempre.
    expect(s2NoteNumber(0, 0)).toBe(1);
    expect(s2NoteNumber(0, 1)).toBe(488);
  });

  it("un giro storto non fa cadere la soglia (#601)", () => {
    // La corsa rossa 48228923670 (797 ms) accanto ai valori di main dello
    // stesso giorno (400, 501 ms).
    const values = s2Values([round(797), round(400), round(501)]);
    expect(values["S2.noteSwitch.p95"]).toBe(501);
    expect(values["S2.noteSwitch.p95"]).toBeLessThanOrEqual(ci["S2.noteSwitch.p95"]!);
  });

  it("un cambio di nota più lento in ogni giro passa la soglia", () => {
    const values = s2Values([round(820), round(905), round(860)]);
    expect(values["S2.noteSwitch.p95"]).toBe(860);
    expect(values["S2.noteSwitch.p95"]).toBeGreaterThan(ci["S2.noteSwitch.p95"]!);
  });

  it("un giro senza passaggi misurati rende la misura nulla", () => {
    expect(s2Values([round(400), round(0, 0), round(420)])["S2.noteSwitch.p95"]).toBeNull();
    expect(s2Values([round(400), null, round(420)])["S2.noteSwitch.p95"]).toBeNull();
    expect(() => s2Values([])).toThrow();
  });

  it("il referto dice i p95 e i campioni di ogni giro", () => {
    expect(s2Summary([round(400), round(501, 19), null])).toBe("giri: p95 400/501/— ms, campioni 20/19/0");
  });
});
