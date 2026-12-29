import { describe, expect, it } from "vitest";
import fixture from "./traiettoria.fixture.json";
import {
  organic,
  PRESETS,
  PRESET_IDS,
  worldCanRest,
  worldLand,
  worldMake,
  worldNear,
  worldPrep,
  worldSeed,
  worldShake,
  worldShock,
  worldStep,
  worldWake,
  type PhysicsConfig,
  type PresetId,
  type ToolKind,
} from "./index";

const rnd = (seed: number) => () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function makeWorld(n: number, edges: readonly (readonly [number, number])[]) {
  const clean = edges.filter(([a, b]) => a !== b);
  const w = worldMake(n, clean.length);
  clean.forEach(([a, b], e) => {
    w.ea[e] = a;
    w.eb[e] = b;
  });
  return w;
}

function fake(n: number, seed = 7) {
  const r = rnd(seed);
  const edges: [number, number][] = [];
  const hubs = Math.max(1, Math.round(n / 14));
  for (let i = hubs; i < n; i++) {
    if (r() < 0.1) continue;
    const h = Math.floor(r() * hubs);
    edges.push([i, r() < 0.7 ? h : hubs + Math.floor(r() * (i - hubs + 1))]);
    if (r() < 0.12) edges.push([i, Math.floor(r() * n)]);
  }
  for (let h = 1; h < hubs; h++) if (r() < 0.6) edges.push([h, Math.floor(r() * h)]);
  return makeWorld(n, edges);
}

const SHAPES = {
  vault: (n: number, seed: number) => fake(n, seed),
  stella: (n: number) => makeWorld(n, Array.from({ length: n - 1 }, (_, i) => [0, i + 1] as const)),
  cricca: (n: number) => {
    const m = Math.min(n, 40);
    const ed: [number, number][] = [];
    for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) ed.push([i, j]);
    for (let i = m; i < n; i++) ed.push([i, i % m]);
    return makeWorld(n, ed);
  },
  catena: (n: number) => makeWorld(n, Array.from({ length: n - 1 }, (_, i) => [i, i + 1] as const)),
  griglia: (n: number) => {
    const s = Math.floor(Math.sqrt(n));
    const ed: [number, number][] = [];
    for (let i = 0; i < s * s; i++) {
      if (i % s < s - 1) ed.push([i, i + 1]);
      if (i + s < s * s) ed.push([i, i + s]);
    }
    return makeWorld(n, ed);
  },
};

function ready(w: ReturnType<typeof worldMake>, P: PhysicsConfig, seed = 3) {
  worldPrep(w, P);
  for (let i = 0; i < w.n; i++) w.r[i] = 4 + Math.min(9, Math.sqrt(w.deg[i]!) * 1.7);
  worldPrep(w, P);
  worldSeed(w, P, rnd(seed), null);
  return w;
}

describe("grafo/sim", () => {
  it("traiettoria combacia col prototipo entro 1e-6 per tutti i 6 preset", () => {
    const steps = [1, 30, 120, 300] as const;
    for (const name of PRESET_IDS) {
      const P = PRESETS[name]();
      const w = makeWorld(fixture.n, fixture.edges as [number, number][]);
      for (let i = 0; i < fixture.n; i++) w.r[i] = fixture.r[i]!;
      worldPrep(w, P);
      worldSeed(w, P, rnd(fixture.seed), null);
      w.alpha = 1;
      const expected = fixture.presets[name as PresetId];
      for (let step = 1; step <= 300; step++) {
        worldStep(w, P);
        if ((steps as readonly number[]).includes(step)) {
          const snap = expected[String(step) as "1" | "30" | "120" | "300"];
          expect(Math.abs(w.alpha - snap.alpha)).toBeLessThan(1e-6);
          let sum = 0;
          for (let i = 0; i < fixture.n; i++) sum += Math.abs(w.x[i]!) + Math.abs(w.y[i]!);
          expect(Math.abs(sum - snap.sum)).toBeLessThan(1e-6);
          fixture.sampleIdx.forEach((idx, k) => {
            expect(Math.abs(w.x[idx]! - snap.xy[k]![0]!)).toBeLessThan(1e-6);
            expect(Math.abs(w.y[idx]! - snap.xy[k]![1]!)).toBeLessThan(1e-6);
          });
        }
      }
    }
  });

  it("il passo che si allunga a metà riusa la spinta del tick prima, non una vuota", () => {
    const P = organic();
    const w = makeWorld(3, [[0, 1]]);
    w.r.fill(5);
    worldPrep(w, P);
    worldSeed(w, P, rnd(3), null);
    w.alpha = 1;
    worldStep(w, P);
    expect(w.tick % 2).toBe(1);
    expect(w.rx.some((force) => force !== 0)).toBe(true);
    const kept = Array.from(w.rx);
    w.eco = 1;
    worldStep(w, P);
    expect(Array.from(w.rx)).toEqual(kept);
  });

  it("tenuta: ogni preset si posa entro 3600 passi, regge una spinta e poi resta fermo", () => {
    for (const n of [36, 120]) {
      for (const name of PRESET_IDS) {
        const P = PRESETS[name]();
        const w = ready(fake(n, 11), P);
        w.alpha = 1;
        let steps = 0;
        for (; steps < 3600; steps++) {
          if (worldCanRest(w, P)) {
            while (!worldLand(w)) steps++;
            break;
          }
          worldStep(w, P);
        }
        expect(steps).toBeLessThan(3600);

        worldWake(w, 0.3);
        w.vx[1] = w.vx[1]! + 600;
        let again = 0;
        for (; again < 3600; again++) {
          if (worldCanRest(w, P)) {
            while (!worldLand(w)) again++;
            break;
          }
          worldStep(w, P);
        }
        expect(again).toBeLessThan(3600);

        const snapX = Array.from(w.x.slice(0, 8));
        for (let i = 0; i < 30; i++) {
          if (!worldCanRest(w, P)) worldStep(w, P);
        }
        expect(Array.from(w.x.slice(0, 8))).toEqual(snapX);
      }
    }
  });

  // Calcolo puro: 22 mondi da 400 passi per forma, ~4 s da solo; sotto la CI carica
  // supera i 5 s di Vitest. Stesso margine della prova «caso» sotto.
  it("estremi: ogni manopola ai due capi su tutte le forme resta finita", () => {
    const ends: Record<string, [number, number]> = {
      repulsion: [100, 20000],
      baseLength: [30, 400],
      spread: [0.5, 2.5],
      springStiffness: [0.002, 1],
      springDamping: [0, 1],
      gravity: [0, 0.2],
      friction: [0.5, 0.999],
      maxSpeed: [100, 4000],
      degreeWeight: [0, 3],
      bounce: [0, 1],
      cooling: [0.9, 0.999],
    };
    const shapeNames = Object.keys(SHAPES) as (keyof typeof SHAPES)[];
    for (const shape of shapeNames) {
      for (const [k, [lo, hi]] of Object.entries(ends)) {
        for (const v of [lo, hi]) {
          const P = { ...organic(), [k]: v };
          const w = ready(SHAPES[shape](36, 11), P);
          w.alpha = 1;
          for (let s = 0; s < 400; s++) worldStep(w, P);
          for (let i = 0; i < w.n; i++) {
            expect(Number.isFinite(w.x[i]!)).toBe(true);
            expect(Number.isFinite(w.y[i]!)).toBe(true);
          }
        }
      }
    }
  }, 30_000);

  it("caso: 120 prove casuali con agitazione, vortice, strumenti e scosse restano finite", () => {
    const r = rnd(99);
    const U = (a: number, b: number) => a + (b - a) * r();
    const shapeNames = Object.keys(SHAPES) as (keyof typeof SHAPES)[];
    const tools: ToolKind[] = ["magnet", "blow", "stir", "heat", "ice"];
    for (let t = 0; t < 120; t++) {
      const P: PhysicsConfig = {
        ...organic(),
        repulsion: U(100, 20000),
        baseLength: U(30, 400),
        spread: U(0.5, 2.5),
        springStiffness: r() < 0.4 ? 1 : U(0.002, 1),
        springDamping: r() < 0.3 ? 1 : U(0, 1),
        gravity: r() < 0.2 ? 0 : U(0, 0.2),
        friction: U(0.5, 0.999),
        maxSpeed: U(100, 4000),
        degreeWeight: r() < 0.3 ? 0 : U(0, 3),
        collisions: r() < 0.7,
        theta: U(0.5, 1.4),
        bounce: U(0, 1),
        temperature: r() < 0.5 ? 0 : U(0, 900),
        swirl: r() < 0.7 ? 0 : U(-2, 2),
      };
      const n = [36, 64, 120][t % 3]!;
      const shape = shapeNames[t % shapeNames.length]!;
      const w = ready(SHAPES[shape](n, t), P, t);
      w.alpha = 1;
      if (t % 5 === 0) {
        w.drag = 3;
        w.px = 4000;
        w.py = -3000;
      }
      if (t % 7 === 0) {
        w.tool = { kind: tools[t % tools.length]!, x: 0, y: 0, r: 300, k: 9000 };
      }
      for (let i = 0; i < 500; i++) {
        worldStep(w, P);
        if (i === 200) {
          worldShake(w, 3000);
          worldShock(w, 10, 10, 300, 4000);
          w.drag = -1;
        }
      }
      for (let i = 0; i < w.n; i++) {
        expect(Number.isFinite(w.x[i]!)).toBe(true);
        expect(Number.isFinite(w.y[i]!)).toBe(true);
      }
    }
  }, 30_000);

  it("casi limite: grafo vuoto (n=0) e un solo nodo (n=1)", () => {
    const P = organic();
    const w0 = worldMake(0, 0);
    worldPrep(w0, P);
    worldSeed(w0, P, rnd(1), null);
    worldStep(w0, P);
    expect(worldNear(w0, 0, 0, 20, () => 6)).toBe(-1);

    const w1 = worldMake(1, 0);
    w1.r[0] = 6;
    worldPrep(w1, P);
    worldSeed(w1, P, rnd(1), null);
    worldStep(w1, P);
    expect(Number.isFinite(w1.x[0]!)).toBe(true);
    expect(worldNear(w1, w1.x[0]!, w1.y[0]!, 20, () => 6)).toBe(0);
  });
});
