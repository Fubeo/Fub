import { describe, expect, it } from "vitest";
import { tintNightPixels, type RgbTriple } from "./night";

const PAPER: RgbTriple = [27, 36, 30];
const INK: RgbTriple = [228, 233, 230];

describe("editors/pdf/night", () => {
  it("mappa il bianco puro sulla carta scura e il nero puro sull'inchiostro chiaro", () => {
    const data = new Uint8ClampedArray([
      255, 255, 255, 255, // bianco -> paper
      0, 0, 0, 255,       // nero -> ink
    ]);
    tintNightPixels(data, PAPER, INK);
    expect([data[0], data[1], data[2], data[3]]).toEqual([27, 36, 30, 255]);
    expect([data[4], data[5], data[6], data[7]]).toEqual([228, 233, 230, 255]);
  });

  it("preserva la tinta dominante dei colori saturi invece di invertirli a complementari", () => {
    // Rosso saturo: dopo la ritintura deve restare prevalentemente rosso (R > G e R > B)
    const red = new Uint8ClampedArray([220, 30, 30, 255]);
    tintNightPixels(red, PAPER, INK);
    expect(red[0]!).toBeGreaterThan(red[1]!);
    expect(red[0]!).toBeGreaterThan(red[2]!);
    expect(red[3]).toBe(255);
  });
});
