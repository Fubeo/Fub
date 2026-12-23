// I conti degli oggetti (T26), senza riquadro: le maniglie, la presa, il lazo.
import { describe, expect, it } from "vitest";
import type { DocObject } from "../engine/protocol";
import { objectStart } from "../object-at";
import { floats, fromLast } from "./choice";
import { around, bounds } from "./frame";
import { boundsParams, inTurned, moved, resized, turned } from "./handles";
import { taken, traced, type LassoPoint } from "./lasso";
import { grabbed, inText, topmost } from "./pick";

const object = (over: Partial<DocObject> = {}): DocObject => ({
  page: 0, x: 100, y: 100, w: 80, h: 40, deg: 0, flipH: false, flipV: false, pos: { story: "body", path: [0], off: 0 },
  wrap: "square", kind: "shape", movable: true, resizable: true, min: 4, textBox: false, boxes: [], parts: [], hf: false, svg: null, alt: "", ink: null, ...over,
});

describe("le maniglie", () => {
  it("un lato muove solo il suo lato", () => {
    expect(resized(object(), "e", 20, 9, 595)).toEqual({ x: 100, y: 100, w: 100, h: 40 });
    expect(resized(object(), "n", 9, -10, 595)).toEqual({ x: 100, y: 90, w: 80, h: 50 });
  });
  it("l'angolo di un'immagine tiene le proporzioni, quello di una forma no", () => {
    expect(resized(object({ kind: "image" }), "se", 40, 0, 595)).toEqual({ x: 100, y: 100, w: 120, h: 60 });
    expect(resized(object(), "se", 40, 0, 595)).toEqual({ x: 100, y: 100, w: 120, h: 40 });
  });
  it("non si va sotto il minimo né oltre la carta", () => {
    expect(resized(object(), "w", 500, 0, 595)).toEqual({ x: 156, y: 100, w: 24, h: 40 });
    expect(resized(object(), "e", 5000, 0, 595).w).toBe(595);
    const small = resized(object({ kind: "image" }), "se", -500, -500, 595);
    expect(small.w / small.h).toBeCloseTo(2);
    expect(small.h).toBeGreaterThanOrEqual(16);
  });
  it("ruotato, l'angolo opposto resta fermo sulla carta", () => {
    const from = object({ deg: 90 });
    const to = resized(from, "se", -10, 20, 595);
    const corner = (b: { x: number; y: number; w: number; h: number }) => {
      const p = turned(-b.w / 2, -b.h / 2, 90);
      return { x: b.x + b.w / 2 + p.x, y: b.y + b.h / 2 + p.y };
    };
    expect(to.w).toBeCloseTo(100);
    expect(to.h).toBeCloseTo(50);
    expect(corner(to).x).toBeCloseTo(corner(from).x);
    expect(corner(to).y).toBeCloseTo(corner(from).y);
  });
  it("si manda solo ciò che cambia, e nella riga mai il posto", () => {
    const from = object();
    expect(boundsParams(from, from)).toEqual({});
    expect(boundsParams(from, { ...from, w: 90 })).toEqual({ width: 90 });
    expect(boundsParams(from, { ...from, x: 90, w: 90 })).toEqual({ width: 90, page: 0, x: 90, y: 100 });
    expect(boundsParams(object({ wrap: "inline" }), { ...from, x: 90, w: 90 })).toEqual({ width: 90 });
  });
  it("lo spostamento si ferma ai bordi del foglio", () => {
    expect(moved([object()], -500, 10, 595, 842)).toEqual({ x: -100, y: 10 });
    expect(moved([object()], 500, 5000, 595, 842)).toEqual({ x: 415, y: 702 });
    // Uno che esce già dal foglio non salta dentro da solo.
    expect(moved([object({ x: -20 })], -5, 0, 595, 842)).toEqual({ x: 0, y: 0 });
  });
});

describe("la presa", () => {
  it("dentro e appena fuori, ruotata con l'oggetto", () => {
    expect(grabbed(object(), { x: 140, y: 120 })).toBe(true);
    expect(grabbed(object(), { x: 96, y: 120 })).toBe(true);
    expect(grabbed(object(), { x: 90, y: 120 })).toBe(false);
    expect(grabbed(object({ deg: 90 }), { x: 140, y: 85 })).toBe(true);
    expect(grabbed(object({ deg: 90 }), { x: 105, y: 120 })).toBe(false);
  });
  it("in una casella di testo si scrive: si prende dal bordo, o ovunque se è stretta", () => {
    expect(grabbed(object({ textBox: true }), { x: 140, y: 120 })).toBe(false);
    expect(grabbed(object({ textBox: true }), { x: 101, y: 120 })).toBe(true);
    expect(grabbed(object({ textBox: true, h: 12 }), { x: 140, y: 106 })).toBe(true);
    expect(grabbed(object({ kind: "group", boxes: [[110, 105, 40, 30]] }), { x: 130, y: 120 })).toBe(false);
    expect(grabbed(object({ kind: "group", boxes: [[110, 105, 40, 30]] }), { x: 165, y: 120 })).toBe(true);
  });
  it("le caselle di un gruppo ruotato restano diritte dove il motore le disegna, la casella da sola gira", () => {
    // Il gruppo (100, 100, 80, 40) a 90°: si vede in (120, 80, 40, 80); la sua casella non gira con lui.
    const group = object({ kind: "group", deg: 90, boxes: [[110, 105, 50, 30]], parts: [7] });
    expect(inText(group, { x: 112, y: 107 })).toBe(true);
    expect(grabbed(group, { x: 130, y: 120 })).toBe(false);
    expect(inText(group, { x: 140, y: 90 })).toBe(false);
    expect(grabbed(group, { x: 140, y: 90 })).toBe(true);
    // Il bordo della casella che sporge dal gruppo ruotato prende il gruppo.
    expect(grabbed(group, { x: 107, y: 120 })).toBe(true);
    const box = object({ textBox: true, deg: 90, parts: [7] });
    expect(inText(box, { x: 140, y: 85 })).toBe(true);
    expect(inText(box, { x: 105, y: 120 })).toBe(false);
  });
  it("il testo di una casella ruotata si prende dove si vede", () => {
    // Una riga di 60 per 10 col centro in (100, 100).
    const line = { x: 70, y: 95, w: 60, h: 10 };
    expect(inTurned(line, 0, { x: 125, y: 100 })).toBe(true);
    expect(inTurned(line, 30, { x: 122, y: 113 })).toBe(true);
    expect(inTurned(line, 30, { x: 125, y: 99 })).toBe(false);
    // Coricata, il motore la dà già coi lati scambiati.
    expect(inTurned({ x: 95, y: 70, w: 10, h: 60 }, 90, { x: 100, y: 127 })).toBe(true);
    expect(inTurned({ x: 95, y: 70, w: 10, h: 60 }, 270, { x: 120, y: 100 })).toBe(false);
  });
  it("vince il più in alto; dietro al testo e nell'altra zona non si prende", () => {
    const top = object({ alt: "sopra" });
    expect(topmost([top, object()], { x: 140, y: 120 }, false)).toBe(top);
    expect(topmost([object({ wrap: "behindText" })], { x: 140, y: 120 }, false)).toBeNull();
    expect(topmost([object({ hf: true })], { x: 140, y: 120 }, false)).toBeNull();
    expect(topmost([object({ hf: true })], { x: 140, y: 120 }, true)).not.toBeNull();
  });
});

describe("il lazo", () => {
  const ring: LassoPoint[] = [{ x: 90, y: 90 }, { x: 150, y: 90 }, { x: 150, y: 150 }, { x: 90, y: 150 }];
  it("prende ciò che sta dentro per più di metà", () => {
    expect(taken(object(), ring)).toBe(true);
    expect(taken(object({ x: 130 }), ring)).toBe(false);
  });
  it("scarta i punti fitti e dirada i giri lunghissimi", () => {
    expect(traced(ring, { x: 90.5, y: 150 })).toBe(ring);
    let long: readonly LassoPoint[] = [];
    for (let i = 0; i < 3000; i++) long = traced(long, { x: i * 2, y: 0 });
    expect(long.length).toBeLessThanOrEqual(512);
  });
});

describe("la scelta", () => {
  it("un oggetto è una selezione corta in un paragrafo solo", () => {
    const at = (off: number, path = [0]) => ({ story: "body" as const, path, off });
    expect(objectStart({ anchor: at(7), focus: at(4) })).toEqual(at(4));
    expect(objectStart({ anchor: at(4), focus: at(4) })).toBeNull();
    expect(objectStart({ anchor: at(4), focus: at(9) })).toBeNull();
    expect(objectStart({ anchor: at(4), focus: at(5, [1]) })).toBeNull();
    expect(objectStart(null)).toBeNull();
  });
  it("si toglie dal fondo, e si muove solo ciò che galleggia", () => {
    const at = (path: number[], off: number) => object({ pos: { story: "body", path, off } });
    const list = [at([2], 0), at([10], 3), at([2], 9)];
    expect(fromLast(list.map((o) => o.pos)).map((pos) => [...pos.path, pos.off])).toEqual([[10, 3], [2, 9], [2, 0]]);
    expect([object(), object({ wrap: "inline" }), object({ movable: false })].map(floats)).toEqual([true, false, false]);
  });
  it("la cornice di più oggetti li contiene anche ruotati", () => {
    const b = bounds(object({ deg: 90 }));
    expect([b.x, b.y, b.w, b.h].map(Math.round)).toEqual([120, 80, 40, 80]);
    const all = around([object(), object({ x: 300, y: 200 })]);
    expect([all.x, all.y, all.w, all.h].map(Math.round)).toEqual([100, 100, 280, 140]);
  });
  it("su due pagine la cornice arriva fino all'oggetto dell'altra pagina", () => {
    const all = around([object(), object({ page: 1 })], [0, 860]);
    expect([all.x, all.y, all.w, all.h].map(Math.round)).toEqual([100, 100, 80, 900]);
    const back = around([object({ page: 1 }), object()], [0, 860]);
    expect(Math.round(back.y)).toBe(100 - 860);
  });
});
