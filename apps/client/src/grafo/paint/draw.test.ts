import { describe, expect, it, vi } from "vitest";
import { createLabelMemory } from "../labels";
import { lookOf } from "../looks";
import { PRESETS, worldMake } from "../sim";
import { drawGraph } from "./draw";
import type { DrawScene, PathLayer, ThemeColors } from "./types";

function fakeCtx() {
  const grad = { addColorStop: vi.fn() };
  const calls: string[] = [];
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(() => calls.push("fillRect")),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(() => calls.push("arc")),
    roundRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    strokeText: vi.fn(),
    fillText: vi.fn(),
    createRadialGradient: vi.fn(() => grad),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, raw: ctx, calls };
}

const COLORS: ThemeColors = {
  text: "#111111",
  muted: "#666666",
  line: "#888888",
  edge: "#777777",
  soft: "#cccccc",
  accent: "#cc3300",
  wash: "#ffeeee",
  sheet: "#ffffff",
  chip: "#f0f0f0",
  node: "#333333",
  g: ["#111", "#222", "#333", "#444", "#555", "#666", "#777", "#888"],
  dark: false,
  font: "sans-serif",
};

function makeScene(n = 5, edges: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4]]): DrawScene {
  const w = worldMake(n, edges.length);
  for (let i = 0; i < n; i++) {
    w.x[i] = (i - n / 2) * 40;
    w.y[i] = (i % 2) * 30;
    w.r[i] = 6;
  }
  edges.forEach(([a, b], e) => {
    w.ea[e] = a;
    w.eb[e] = b;
  });
  return {
    W: 800,
    H: 600,
    dpr: 1,
    cam: { x: 0, y: 0, k: 1 },
    C: COLORS,
    conf: { v: 3, physics: PRESETS.organico(), graphics: lookOf("organico"), preset: "organico", base: "organico", nodeStyle: "cerchi" },
    w,
    meta: Array.from({ length: n }, (_, i) => ({ id: `n${i}.md`, t: `Nota ${i}`, kind: "note" as const, g: 0, deg: 2 })),
    sx: new Float32Array(n),
    sy: new Float32Array(n),
    rr: new Float32Array(n),
    a: new Float32Array(n).fill(1),
    ws: new Float32Array(n),
    wa: new Float32Array(n),
    wv: new Float32Array(n),
    sprites: new Map(),
    hl: [],
    near: new Map(),
    adjO: new Int32Array(n + 1),
    adjE: new Int32Array(0),
    hover: -1,
    focus: -1,
    sel: -1,
    lit: 0,
    hot: false,
    paused: false,
    panned: false,
    to: null,
    ripples: [],
    toolAt: null,
    tool: "hand",
    mode: "esplora",
    seed: 0,
    open: new Set<number>(),
    q: "",
    only: null,
    try: null,
    labels: createLabelMemory(),
    reduced: true,
  };
}

describe("grafo/paint/draw", () => {
  it("disegna 5 nodi e 4 archi e rende false a grafo fermo", () => {
    const sc = makeScene();
    const main = fakeCtx();
    const grid = fakeCtx();
    drawGraph(sc, main.ctx, grid.ctx, 1000, null, (t) => t.length * 6);
    const more = drawGraph(sc, main.ctx, grid.ctx, 1300, null, (t) => t.length * 6);
    expect(more).toBe(false);
    expect(main.raw.arc.mock.calls.length).toBeGreaterThanOrEqual(5);
  });

  it("con hot vero e scie accese usa destination-out; con path chiama draw e rings", () => {
    const sc = makeScene();
    sc.hot = true;
    sc.reduced = false;
    sc.conf.graphics.trail = true;
    const ops: string[] = [];
    const main = fakeCtx();
    const origFill = main.raw.fillRect;
    main.raw.fillRect = vi.fn((...args: Parameters<typeof origFill>) => {
      ops.push(main.raw.globalCompositeOperation);
      return origFill(...args);
    });
    const grid = fakeCtx();
    const path: PathLayer = {
      frame: false,
      ix: () => null,
      bounds: () => [0, 0, 1, 1],
      draw: vi.fn(() => true),
      rings: vi.fn(),
    };
    const more = drawGraph(sc, main.ctx, grid.ctx, 1000, path, (t) => t.length * 6);
    expect(more).toBe(true);
    expect(ops).toContain("destination-out");
    expect(path.draw).toHaveBeenCalledTimes(1);
    expect(path.rings).toHaveBeenCalledTimes(1);
  });

  it("oltre 4000 nodi e k < 0.5 disegna punti (dots)", () => {
    const sc = makeScene(4005, []);
    sc.cam.k = 0.2;
    const main = fakeCtx();
    const grid = fakeCtx();
    drawGraph(sc, main.ctx, grid.ctx, 1000, null, () => 10);
    expect(main.raw.fillRect.mock.calls.length).toBeGreaterThan(100);
    expect(main.raw.arc.mock.calls.length).toBe(0);
  });
});
