import { describe, expect, it } from "vitest";
import type { DisplayItem } from "../engine/display";
import { boundsOfAll, itemBounds, touches } from "./bounds";

describe("dove cadono le voci della lista (T19)", () => {
  it("lettere: dalla prima all'ultima, con una misura di margine sopra e dopo", () => {
    const b = itemBounds({ k: "g", fi: 1, f: "Carlito", w: 400, i: false, z: 10, c: "#000000", a: 1, cl: [[100, 50, "a"], [120, 50, "b"]] });
    expect(b).toEqual([95, 37.5, 135, 56]);
  });

  it("riempimenti, immagini, linee e inchiostro", () => {
    expect(itemBounds({ k: "f", r: [10, 20, -5, 5], c: "#000000", a: 1 })).toEqual([5, 20, 10, 25]);
    expect(itemBounds({ k: "m", r: [0, 0, 4, 4], m: "a.png" })).toEqual([0, 0, 4, 4]);
    expect(itemBounds({ k: "l", p: [0, 10, 100, 10], w: 2, c: "#000000", a: 1 })).toEqual([-2, 8, 102, 12]);
    expect(itemBounds({ k: "i", p: [[5, 5], [15, 25]], w: 3, c: "#000000", a: 1 })).toEqual([1, 1, 19, 29]);
  });

  it("un tracciato: ogni punto, anche quelli che guidano le curve, più mezzo bordo", () => {
    expect(itemBounds({ k: "p", s: [[0, 10, 20], [2, 0, 30, 50, 30, 40, 20], [3]], sc: "#000000", w: 2 })).toEqual([-2, 18, 52, 32]);
    expect(itemBounds({ k: "p", s: [[0, 10, 20], [1, 30, 40]], fl: { c: "#ffffff", a: 1 } })).toEqual([9, 19, 31, 41]);
  });

  it("una lettera data come contorno: il suo rettangolo portato sulla pagina", () => {
    expect(itemBounds({ k: "o", p: "M0,0", r: [0, -800, 600, 1000], m: [0.01, 0, 0, 0.01, 100, 50], z: 10, c: "#000000", a: 1 })).toEqual([99, 41, 107, 53]);
  });

  it("un gruppo ruotato porta le sue voci dove le mette la matrice; un ritaglio le stringe", () => {
    const fill: DisplayItem = { k: "f", r: [0, 0, 10, 20], c: "#000000", a: 1 };
    expect(itemBounds({ k: "t", m: [0, 1, -1, 0, 100, 100], d: [fill] })).toEqual([80, 100, 100, 110]);
    expect(itemBounds({ k: "x", r: [5, 5, 100, 10], d: [fill] })).toEqual([5, 5, 10, 15]);
    // Un gruppo vuoto non tocca niente.
    expect(touches(itemBounds({ k: "t", m: [1, 0, 0, 1, 0, 0], d: [] }), [-1e9, -1e9, 1e9, 1e9])).toBe(false);
  });

  it("si toccano anche sul bordo; un numero rotto si dipinge", () => {
    expect(touches([0, 0, 10, 10], [10, 10, 20, 20])).toBe(true);
    expect(touches([0, 0, 10, 10], [10.1, 0, 20, 10])).toBe(false);
    expect(touches([Number.NaN, Number.NaN, Number.NaN, Number.NaN], [50, 50, 60, 60])).toBe(true);
    expect(boundsOfAll([])).toEqual([Infinity, Infinity, -Infinity, -Infinity]);
  });
});
