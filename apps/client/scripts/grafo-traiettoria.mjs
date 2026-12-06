#!/usr/bin/env node
// Generatore della traiettoria di riferimento del motore del grafo (T2).
// Legge `PLAN-ui/graph-sim.js` (o da `origin/piano/cornice-grafo`) e scrive
// `src/grafo/sim/traiettoria.fixture.json`.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = path.resolve(HERE, "..");
const REPO_DIR = path.resolve(CLIENT_DIR, "../..");
const OUT_FILE = path.join(CLIENT_DIR, "src/grafo/sim/traiettoria.fixture.json");

const argOf = (prefix) => process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length);
const da = argOf("--da=");
const rapporto = argOf("--rapporto=");

function loadSimSource() {
  if (da) return fs.readFileSync(da, "utf8");
  const local = path.join(REPO_DIR, "PLAN-ui/graph-sim.js");
  if (fs.existsSync(local)) return fs.readFileSync(local, "utf8");
  return execFileSync("git", ["show", "origin/piano/cornice-grafo:PLAN-ui/graph-sim.js"], {
    cwd: REPO_DIR,
    encoding: "utf8",
  });
}

const src = loadSimSource();
const ctx = vm.createContext({
  performance,
  Math,
  Number,
  Array,
  Object,
  Float32Array,
  Float64Array,
  Int32Array,
  Uint16Array,
  Uint8Array,
});
const E = vm.runInContext(
  `(() => { ${src}\nreturn { organic, PRESETS, worldMake, worldPrep, worldSeed, worldStep, worldSettle, worldShake, worldShock, worldCanRest, worldLand, worldWake, alive, G_DT }; })()`,
  ctx,
);

const rnd = (seed) => () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function fakeEdges(n, seed = 7) {
  const r = rnd(seed);
  const edges = [];
  const hubs = Math.max(1, Math.round(n / 14));
  for (let i = hubs; i < n; i++) {
    if (r() < 0.1) continue;
    const h = Math.floor(r() * hubs);
    edges.push([i, r() < 0.7 ? h : hubs + Math.floor(r() * (i - hubs + 1))]);
    if (r() < 0.12) edges.push([i, Math.floor(r() * n)]);
  }
  for (let h = 1; h < hubs; h++) if (r() < 0.6) edges.push([h, Math.floor(r() * h)]);
  return edges.filter(([a, b]) => a !== b);
}

function makeWorld(n, edges) {
  const w = E.worldMake(n, edges.length);
  edges.forEach(([a, b], e) => {
    w.ea[e] = a;
    w.eb[e] = b;
  });
  return w;
}

function ready(w, P, seed = 3) {
  E.worldPrep(w, P);
  for (let i = 0; i < w.n; i++) w.r[i] = 4 + Math.min(9, Math.sqrt(w.deg[i]) * 1.7);
  E.worldPrep(w, P);
  E.worldSeed(w, P, rnd(seed), null);
  return w;
}

if (rapporto === "velocita") {
  for (const n of [36, 400, 2000]) {
    const P = E.PRESETS.organico();
    const w = ready(makeWorld(n, fakeEdges(n, 5)), P);
    w.alpha = 1;
    for (let i = 0; i < 60; i++) E.worldStep(w, P);
    const t0 = performance.now();
    for (let i = 0; i < 60; i++) E.worldStep(w, P);
    console.log(`${n}: ${((performance.now() - t0) / 60).toFixed(3)} ms/passo`);
  }
  process.exit(0);
}

if (rapporto === "fasi") {
  for (const T of [0, 80, 300, 900]) {
    const P = { ...E.organic(), temperature: T };
    const w = ready(makeWorld(120, fakeEdges(120, 21)), P);
    w.alpha = 1;
    for (let i = 0; i < 600; i++) E.worldStep(w, P);
    console.log(`T=${T}: energy=${w.energy.toFixed(1)}, vmax=${w.vmax.toFixed(1)}`);
  }
  process.exit(0);
}

const N = 450;
const SEED = 3;
const EDGES = fakeEdges(N, 7);
const STEPS = [1, 30, 120, 300];
const SAMPLE_IDX = Array.from({ length: 24 }, (_, k) => k * 19);

const baseW = ready(makeWorld(N, EDGES), E.organic(), SEED);
const radii = Array.from(baseW.r);

const presets = {};
for (const name of Object.keys(E.PRESETS)) {
  const P = E.PRESETS[name]();
  const w = ready(makeWorld(N, EDGES), P, SEED);
  w.alpha = 1;
  const snapshots = {};
  for (let step = 1; step <= 300; step++) {
    E.worldStep(w, P);
    if (STEPS.includes(step)) {
      let sum = 0;
      for (let i = 0; i < N; i++) sum += Math.abs(w.x[i]) + Math.abs(w.y[i]);
      snapshots[String(step)] = {
        alpha: w.alpha,
        sum,
        xy: SAMPLE_IDX.map((i) => [w.x[i], w.y[i]]),
      };
    }
  }
  presets[name] = snapshots;
}

const fixture = {
  _generato: "node scripts/grafo-traiettoria.mjs",
  n: N,
  seed: SEED,
  sampleIdx: SAMPLE_IDX,
  edges: EDGES,
  r: radii,
  presets,
};

fs.writeFileSync(OUT_FILE, `${JSON.stringify(fixture, null, 2)}\n`, "utf8");
console.log(`scritta ${OUT_FILE} (${Object.keys(presets).length} preset, ${N} nodi)`);
