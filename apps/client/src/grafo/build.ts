// Costruzione del mondo del grafo a partire dal payload (portata da `PLAN-ui/graph.js` righe 39–93, T10).
import { pageName } from "../rules/mirrored";
import type { GraphConf } from "./config";
import { baseR } from "./paint/scene";
import type { NodeKind, NodeMeta } from "./paint/types";
import type { GraphPayload } from "./payload";
import { worldMake, worldPrep, worldSeed, type World } from "./sim";

export interface BuildInput {
  conf: GraphConf;
  load: number;
  shuffle: number;
  pos: ReadonlyMap<string, [number, number]>;
  pins: ReadonlySet<string>;
}

export interface Built {
  w: World;
  meta: NodeMeta[];
  idx: Map<string, number>;
  adjO: Int32Array;
  adjE: Int32Array;
  a: Float32Array;
  groups: readonly string[];
}

export function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rnd(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildGraph(payload: GraphPayload, input: BuildInput): Built {
  const { conf, load, shuffle, pos, pins } = input;
  const list: NodeMeta[] = [];
  const idx = new Map<string, number>();

  // Gruppi ordinati per numero di note decrescente, poi per nome (`localeCompare`);
  // solo i primi 8 prendono `g = 0..7`, gli altri restano a -1.
  const counts = new Map<string, number>();
  for (const id of payload.nodes) {
    const g = payload.groups[id];
    if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  const topGroups = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([name]) => name);
  const groupIdx = new Map<string, number>();
  topGroups.forEach((name, i) => groupIdx.set(name, i));

  for (const id of payload.nodes) {
    const kind: NodeKind = payload.tags.has(id)
      ? "tag"
      : payload.missing.has(id)
        ? "ghost"
        : payload.assets.has(id)
          ? "file"
          : "note";
    const t = kind === "tag" ? id : pageName(id);
    const gName = payload.groups[id];
    const g = gName !== undefined && groupIdx.has(gName) ? groupIdx.get(gName)! : -1;
    idx.set(id, list.length);
    list.push({ id, t, kind, g, deg: 0 });
  }

  const edges: [number, number, number][] = [];
  for (const e of payload.edges) {
    const a = idx.get(e.from);
    const b = idx.get(e.to);
    if (a === undefined || b === undefined || a === b) continue;
    const kb = list[b]!.kind;
    const ka = list[a]!.kind;
    const soft = kb === "tag" || kb === "file" || ka === "tag" || ka === "file" ? 1 : 0;
    edges.push([a, b, soft]);
  }

  // Prova di carico sintetica (`load > 0`), come nel prototipo (`graph.js` 62–69).
  if (load > 0) {
    const r = rnd(4242);
    const hubs = Math.max(2, Math.round(load / 16));
    const fakeGroups = topGroups.length > 0 ? topGroups.length : 1;
    const start = list.length;
    for (let i = 0; i < load; i++) {
      const id = `x${i}`;
      const g = topGroups.length > 0 ? i % fakeGroups : -1;
      idx.set(id, list.length);
      list.push({ id, t: `Nota ${i + 1}`, kind: "note", g, deg: 0, fake: true });
    }
    for (let i = hubs; i < load; i++) {
      if (r() < 0.08) continue;
      const h = Math.floor(r() * hubs);
      const target = r() < 0.7 ? h : hubs + Math.floor(r() * (i - hubs + 1));
      if (i !== target) edges.push([start + i, start + target, 0]);
      if (r() < 0.1) {
        const extra = Math.floor(r() * load);
        if (i !== extra) edges.push([start + i, start + extra, 0]);
      }
    }
    for (let h = 1; h < hubs; h++) {
      if (r() < 0.6) edges.push([start + h, start + Math.floor(r() * h), 0]);
    }
  }

  const n = list.length;
  const m = edges.length;
  const w = worldMake(n, m);
  for (let e = 0; e < m; e++) {
    const [a, b, soft] = edges[e]!;
    w.ea[e] = a;
    w.eb[e] = b;
    w.soft[e] = soft;
  }

  worldPrep(w, conf.physics);
  const cDeg = conf.graphics.sizeByDegree;
  for (let i = 0; i < n; i++) {
    list[i]!.deg = w.deg[i]!;
    w.r[i] = baseR(list[i]!.kind, w.deg[i]!, cDeg);
  }
  worldPrep(w, conf.physics);

  const placed = new Uint8Array(n);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const id = list[i]!.id;
    const p = pos.get(id);
    if (p) {
      w.x[i] = p[0];
      w.y[i] = p[1];
      placed[i] = 1;
      a[i] = 1;
    }
    if (pins.has(id)) w.fixed[i] = 1;
  }
  worldSeed(w, conf.physics, rnd(seedOf(`fub${shuffle}`)), placed);

  // Lista di adiacenza compatta (`adjO`, `adjE`)
  const adjO = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) adjO[i + 1] = adjO[i]! + w.deg[i]!;
  const adjE = new Int32Array(m * 2);
  const cur = new Int32Array(adjO.subarray(0, n));
  for (let e = 0; e < m; e++) {
    const u = w.ea[e]!;
    const v = w.eb[e]!;
    adjE[cur[u]!] = e;
    cur[u] = cur[u]! + 1;
    adjE[cur[v]!] = e;
    cur[v] = cur[v]! + 1;
  }

  return { w, meta: list, idx, adjO, adjE, a, groups: topGroups };
}
