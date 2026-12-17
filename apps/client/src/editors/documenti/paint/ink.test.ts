import { describe, expect, it, vi } from "vitest";
import type { DisplayInk } from "../engine/display";
import { createFakeCanvas, fakePath } from "./fake-canvas";
import { createInkPainter, inkOutline, inkPenOf } from "./ink";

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
  it("una fila di tratti pieni dello stesso colore si riempie una volta, col tracciato ricordato", () => {
    const combine = vi.fn((parts: readonly Path2D[]) => fakePath(`run${parts.length}`));
    const canvas = createFakeCanvas();
    const ink = createInkPainter({ path: fakePath, combine });
    const run = [stroke(), stroke({ p: [[0, 0], [5, 5]] }), stroke({ p: [[9, 9], [1, 3]] })];
    ink.paintRun(canvas.ctx, run);
    ink.paintRun(canvas.ctx, run);
    expect(combine).toHaveBeenCalledTimes(1);
    expect(canvas.only("fill")).toEqual(["fill(path)", "fill(path)"]);
    // Un'altra fila che comincia dallo stesso tratto ha il suo tracciato.
    ink.paintRun(canvas.ctx, run.slice(0, 2));
    expect(combine).toHaveBeenCalledTimes(2);
    ink.paintRun(canvas.ctx, []);
    expect(canvas.only("fill")).toHaveLength(3);
  });
});
