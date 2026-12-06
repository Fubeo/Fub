// Prove per `grafo/frame.ts` (T10): quiete, spinta, risparmio, 3500 nodi, increspature, fase e moto ridotto.
import { describe, expect, it } from "vitest";
import { buildGraph } from "./build";
import { loadConf } from "./config";
import { jump, kick, measurePhase, stepFrame } from "./frame";
import type { GraphPayload } from "./payload";
import { createGraphState } from "./state";

function makePayload(n: number): GraphPayload {
  const nodes = Array.from({ length: n }, (_, i) => `n${i}.md`);
  const edges = nodes.slice(1).map((to, i) => ({ from: nodes[Math.floor(i / 2)]!, to }));
  return {
    nodes,
    edges,
    groups: {},
    tags: new Set(),
    missing: new Set(),
    assets: new Set(),
    modified: {},
    local: null,
    filter: {
      showOrphans: true,
      showAttachments: false,
      showTags: false,
      showMissing: false,
    },
    groupBy: "folder",
    query: "",
    queryInvalid: false,
    groupQueries: [],
  };
}

function makeState(n: number) {
  const conf = loadConf({ getItem: () => null, setItem: () => {} });
  const s = createGraphState(conf);
  s.W = 800;
  s.H = 600;
  const built = buildGraph(makePayload(n), { conf, load: 0, shuffle: 0, pos: new Map(), pins: new Set() });
  s.w = built.w;
  s.meta = built.meta;
  s.idx = built.idx;
  s.adjO = built.adjO;
  s.adjE = built.adjE;
  s.a = new Float32Array(n).fill(1);
  s.ws = new Float32Array(n);
  s.wv = new Float32Array(n);
  s.wa = new Float32Array(n);
  s.sx = new Float32Array(n);
  s.sy = new Float32Array(n);
  s.rr = new Float32Array(n);
  return s;
}

describe("grafo/frame", () => {
  it("a grafo fermo again è falso; dopo kick torna vero", () => {
    const s = makeState(10);
    s.asleep = true;
    const r0 = stepFrame(s, 1000, { max: 3 });
    expect(r0.again).toBe(false);
    expect(kick(s, 0.3)).toBe("frame");
    expect(s.asleep).toBe(false);
    const r1 = stepFrame(s, 1016, { max: 3 });
    expect(r1.again).toBe(true);
  });

  it("20 fotogrammi lenti accendono il risparmio, 90 veloci lo spengono", () => {
    const s = makeState(12);
    kick(s, 0.8);
    // Simula un passo lento (~15 ms).
    let tick = 0;
    const slowClock = () => (tick++ % 2 === 0 ? 0 : 15);
    let now = 1000;
    for (let i = 0; i < 60 && s.w.eco === 0; i++) {
      now += 17;
      s.asleep = false;
      stepFrame(s, now, { max: 3, clock: slowClock });
    }
    expect(s.w.eco).toBeGreaterThan(0);

    // Ora passi veloci (~0.5 ms): dopo ~90 fotogrammi il risparmio torna giù.
    const fastClock = () => (tick++ % 2 === 0 ? 0 : 0.5);
    const ecoBefore = s.w.eco;
    for (let i = 0; i < 160 && s.w.eco === ecoBefore; i++) {
      now += 17;
      s.asleep = false;
      stepFrame(s, now, { max: 3, clock: fastClock });
    }
    expect(s.w.eco).toBeLessThan(ecoBefore);
  });

  it("con 3500 nodi fa al massimo un passo per fotogramma", () => {
    const s = makeState(3500);
    kick(s, 0.5);
    let calls = 0;
    // Ogni chiamata a stepFrame legge clock() 2 volte solo se steps > 0; con dt=0.05 (3*G_DT),
    // se facesse 3 passi, s.acc verrebbe decrementato 3 volte; con max=1 viene azzerato dopo 1 passo.
    const origEnergy = s.w.energy;
    const clock = () => ++calls;
    s.last = 1000;
    stepFrame(s, 1050, { max: 3, clock });
    expect(s.acc).toBe(0);
    expect(calls).toBe(2);
    expect(s.w.energy).not.toBe(origEnergy);
  });

  it("le increspature non superano mai 4", () => {
    const s = makeState(20);
    kick(s, 0.5);
    let now = 1000;
    for (let i = 0; i < 10; i++) {
      now += 17;
      s.w.hit = 500;
      s.w.hx = i * 10;
      s.w.hy = 0;
      s.asleep = false;
      stepFrame(s, now, { max: 3 });
    }
    expect(s.ripples.length).toBeLessThanOrEqual(4);
  });

  it("la fase passa a solido dopo 1,6 s e non prima", () => {
    const s = makeState(10);
    s.mode = "modifica";
    s.conf.physics.temperature = 10;
    // Nodi fermi sul posto: distanza dallo stato medio ~ 0 → solido dopo 1.6 s.
    let changed = false;
    for (let i = 0; i < 90; i++) {
      if (measurePhase(s, 1 / 60)) changed = true;
    }
    // 90 / 60 = 1.5 s < 1.6 s
    expect(changed).toBe(false);
    expect(s.phase).toBe("");
    for (let i = 0; i < 15; i++) {
      if (measurePhase(s, 1 / 60)) changed = true;
    }
    expect(changed).toBe(true);
    expect(s.phase).toBe("solido");
  });

  it("con moto ridotto kick richiede jump e jump porta subito a riposo", () => {
    const s = makeState(12);
    s.reduced = true;
    expect(kick(s, 0.4)).toBe("jump");
    let done = jump(s, 0.4, { clock: () => 0 });
    for (let k = 0; !done && k < 5; k++) done = jump(s, 1e-6, { clock: () => 0 });
    expect(done).toBe(true);
    expect(s.asleep).toBe(true);
    expect(s.hot).toBe(false);
    expect(s.w.vx.every((v) => v === 0)).toBe(true);
  });
});
