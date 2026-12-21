import { describe, expect, it, vi } from "vitest";
import type { DisplayInk } from "../engine/display";
import { createFakeCanvas, fakePath } from "./fake-canvas";
import { createInkPainter, inkOutline, inkPenOf, NIGHT_HIGHLIGHT } from "./ink";
import { adapter } from "../../../theme/adapt";

const stroke = (over: Partial<DisplayInk> = {}): DisplayInk => ({
  k: "i",
  p: [
    [10, 10],
    [20, 14],
    [30, 22],
  ],
  w: 2,
  c: "#1f4e9a",
  a: 1,
  ...over,
});

describe("l'inchiostro delle pagine (T19)", () => {
  it("il contorno viene dalle penne di Fub; un punto solo è un puntino, nessun punto niente", () => {
    expect(inkOutline(stroke())).toMatch(/^M/);
    expect(inkOutline(stroke({ p: [[5, 5]] }))).toMatch(/^M/);
    expect(inkOutline(stroke({ p: [] }))).toBe("");
    expect(inkOutline(stroke({ w: 0 }))).toBe("");
    expect(inkPenOf(stroke())).toBe("marker");
    expect(inkPenOf(stroke({ a: 0.4 }))).toBe("highlighter");
    // La matita del motore (0,85) non è un evidenziatore.
    expect(inkPenOf(stroke({ a: 0.85 }))).toBe("marker");
    expect(inkPenOf(stroke({ a: 0.5 }))).toBe("highlighter");
  });

  it("un tratto pieno si riempie col suo colore; un tratto velato si fonde con la carta", () => {
    const canvas = createFakeCanvas();
    const ink = createInkPainter({ path: fakePath });
    ink.paint(canvas.ctx, stroke());
    ink.paint(canvas.ctx, stroke({ a: 0.4, c: "#ffe066" }));
    expect(canvas.calls).toEqual([
      "globalAlpha=1",
      'fillStyle="#1f4e9a"',
      "fill(path)",
      "globalAlpha=0.4",
      'fillStyle="#ffe066"',
      'globalCompositeOperation="multiply"',
      "fill(path)",
      'globalCompositeOperation="source-over"',
    ]);
  });

  it("di notte la penna si schiarisce; l'evidenziatore resta del suo colore, un velo più leggero sopra la carta", () => {
    const night = adapter({ bg: "#1c211e", ink: "#e6ebe7" });
    const canvas = createFakeCanvas();
    const ink = createInkPainter({ path: fakePath });
    ink.paint(canvas.ctx, stroke(), night);
    ink.paint(canvas.ctx, stroke({ a: 0.42, c: "#ffe066" }), night);
    expect(canvas.calls).toEqual([
      "globalAlpha=1",
      `fillStyle=${JSON.stringify(night.color("#1f4e9a", "large"))}`,
      "fill(path)",
      `globalAlpha=${Math.round(0.42 * NIGHT_HIGHLIGHT * 1000) / 1000}`,
      'fillStyle="#ffe066"',
      "fill(path)",
    ]);
  });

  it("il contorno si ricorda per il contenuto del tratto, e i più vecchi si lasciano", () => {
    const path = vi.fn(fakePath);
    const canvas = createFakeCanvas();
    const ink = createInkPainter({ path, kept: 2 });
    ink.paint(canvas.ctx, stroke());
    // Un altro oggetto con gli stessi punti: lo stesso contorno.
    ink.paint(canvas.ctx, stroke({ c: "#000000" }));
    expect(path).toHaveBeenCalledTimes(1);
    ink.paint(canvas.ctx, stroke({ w: 3 }));
    ink.paint(canvas.ctx, stroke({ p: [[0, 0], [1, 1]] }));
    expect(ink.size()).toBe(2);
    ink.paint(canvas.ctx, stroke());
    expect(path).toHaveBeenCalledTimes(4);
  });

  it("una pagina piena d'inchiostro (2000 tratti) si dipinge con un contorno per tratto", () => {
    const path = vi.fn(fakePath);
    const canvas = createFakeCanvas();
    const ink = createInkPainter({ path });
    const strokes = Array.from({ length: 2000 }, (_, i) => stroke({ p: [[i, 0], [i + 4, 6], [i + 9, 2]] }));
    for (const item of strokes) ink.paint(canvas.ctx, item);
    for (const item of strokes) ink.paint(canvas.ctx, item);
    expect(path).toHaveBeenCalledTimes(2000);
    expect(canvas.only("fill")).toHaveLength(4000);
  });
});
