// Stato del mondo del grafo e funzioni di ciclo di vita (portate da `PLAN-ui/graph-sim.js`).
import { G_DT, LAND_STEPS, SLEEP_ALPHA, SLEEP_V } from "./constants";
import { gridMake, type NeighborGrid } from "./grid";
import { alive, type PhysicsConfig } from "./presets";
import { worldStep } from "./step";
import type { QuadTree } from "./tree";

export type ToolKind = "magnet" | "blow" | "stir" | "heat" | "ice";

export interface WorldTool {
  kind: ToolKind;
  x: number;
  y: number;
  r: number;
  k: number;
}

export interface World {
  n: number;
  m: number;
  x: Float32Array;
  y: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  fx: Float32Array;
  fy: Float32Array;
  mass: Float32Array;
  r: Float32Array;
  deg: Uint16Array;
  fixed: Uint8Array;
  ea: Int32Array;
  eb: Int32Array;
  rest: Float32Array;
  mu: Float32Array;
  soft: Uint8Array;
  kxx: Float32Array;
  kxy: Float32Array;
  kyy: Float32Array;
  cxx: Float32Array;
  cxy: Float32Array;
  cyy: Float32Array;
  ox: Float32Array;
  oy: Float32Array;
  dx: Float32Array;
  dy: Float32Array;
  osc: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
  rx: Float32Array;
  ry: Float32Array;
  alpha: number;
  quiet: number;
  energy: number;
  t2: number;
  vmax: number;
  vnet: number;
  win: number;
  drag: number;
  px: number;
  py: number;
  tool: WorldTool | null;
  rng: number;
  rmax: number;
  hit: number;
  hx: number;
  hy: number;
  tick: number;
  eco: number;
  land: number;
  grid: NeighborGrid;
  tree: QuadTree | null;
}

export const clampN = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

export function worldMake(n: number, m: number): World {
  const f = () => new Float32Array(n);
  return {
    n,
    m,
    x: f(),
    y: f(),
    vx: f(),
    vy: f(),
    fx: f(),
    fy: f(),
    mass: f(),
    r: f(),
    deg: new Uint16Array(n),
    fixed: new Uint8Array(n),
    ea: new Int32Array(m),
    eb: new Int32Array(m),
    rest: new Float32Array(m),
    mu: new Float32Array(m),
    soft: new Uint8Array(m),
    kxx: f(),
    kxy: f(),
    kyy: f(),
    cxx: f(),
    cxy: f(),
    cyy: f(),
    ox: f(),
    oy: f(),
    dx: f(),
    dy: f(),
    osc: f(),
    nx: f(),
    ny: f(),
    rx: f(),
    ry: f(),
    alpha: 0,
    quiet: 0,
    energy: 0,
    t2: 0,
    vmax: 0,
    vnet: Infinity,
    win: 0,
    drag: -1,
    px: 0,
    py: 0,
    tool: null,
    rng: 0x9e3779b9,
    rmax: 13,
    hit: 0,
    hx: 0,
    hy: 0,
    tick: 0,
    eco: 0,
    land: 0,
    grid: gridMake(n),
    tree: null,
  };
}

/* quanto spazio vuole attorno un nodo con tanti vicini: le sue foglie gli stanno a ventaglio (types.ts, crowdRadius) */
export const crowd = (deg: number): number => {
  const lin = (k: number) => Math.max(0.6, (k * 0.5) / (2 * Math.PI * 0.8));
  return deg > 12 ? lin(12) * Math.sqrt(deg / 12) : lin(deg);
};

export function worldPrep(w: World, P: PhysicsConfig): void {
  w.deg.fill(0);
  for (let e = 0; e < w.m; e++) {
    const a = w.ea[e]!;
    const b = w.eb[e]!;
    w.deg[a] = w.deg[a]! + 1;
    w.deg[b] = w.deg[b]! + 1;
  }
  let rmax = 4;
  for (let i = 0; i < w.n; i++) {
    w.mass[i] = 1 + Math.log1p(w.deg[i]!) * P.degreeWeight;
    if (w.r[i]! > rmax) rmax = w.r[i]!;
  }
  w.rmax = rmax;
  for (let e = 0; e < w.m; e++) {
    const a = w.deg[w.ea[e]!]!;
    const b = w.deg[w.eb[e]!]!;
    w.rest[e] =
      (a === 1 && b === 1 ? 0.6 : a === 1 ? crowd(b) : b === 1 ? crowd(a) : Math.max(1, crowd(a), crowd(b))) *
      (w.soft[e] ? 0.72 : 1);
  }
  for (let e = 0; e < w.m; e++) {
    const mi = w.mass[w.ea[e]!]!;
    const mj = w.mass[w.eb[e]!]!;
    w.mu[e] = Math.sqrt((mi * mj) / (mi + mj));
  }
}

/* rimette in moto: scalda, e la quiete si rimisura da capo */
export function worldWake(w: World, alpha: number): void {
  w.alpha = Math.max(w.alpha, alpha);
  w.land = 0;
  w.vnet = Infinity;
  w.win = 0;
  w.nx.set(w.x);
  w.ny.set(w.y);
}

/* la semina: ogni componente parte dal suo nodo più collegato, e ogni nodo apre i figli a ventaglio dalla parte opposta a quella da cui è arrivato */
export function worldSeed(
  w: World,
  P: PhysicsConfig,
  rand: () => number,
  placed: ArrayLike<number | boolean> | null,
): void {
  const n = w.n;
  const head = new Int32Array(n).fill(-1);
  const next = new Int32Array(w.m * 2);
  const to = new Int32Array(w.m * 2);
  const via = new Int32Array(w.m * 2);
  for (let e = 0, k = 0; e < w.m; e++) {
    for (const [a, b] of [
      [w.ea[e]!, w.eb[e]!],
      [w.eb[e]!, w.ea[e]!],
    ] as const) {
      to[k] = b;
      via[k] = e;
      next[k] = head[a]!;
      head[a] = k++;
    }
  }
  const seen = new Uint8Array(n);
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => w.deg[b]! - w.deg[a]!);
  const q = new Int32Array(n);
  const dir = new Float32Array(n);
  const span = new Float32Array(n);
  const kids: number[] = [];
  let ring = 0;
  for (const root of order) {
    if (seen[root]) continue;
    if (!(placed && placed[root])) {
      const a = ring * 2.4;
      const d = ring ? 260 + Math.sqrt(ring) * 150 : 0;
      w.x[root] = Math.cos(a) * d;
      w.y[root] = Math.sin(a) * d;
    }
    ring++;
    seen[root] = 1;
    let qh = 0;
    let qt = 0;
    q[qt++] = root;
    dir[root] = rand() * Math.PI * 2;
    span[root] = Math.PI * 2;
    while (qh < qt) {
      const i = q[qh++]!;
      kids.length = 0;
      for (let k = head[i]!; k >= 0; k = next[k]!) {
        const dest = to[k]!;
        if (!seen[dest]) {
          seen[dest] = 1;
          kids.push(k);
        }
      }
      const full = span[i]! >= Math.PI * 2;
      const c = kids.length;
      for (let s = 0; s < c; s++) {
        const kk = kids[s]!;
        const j = to[kk]!;
        const t = c === 1 ? 0 : s / (c - (full ? 0 : 1)) - (full ? 0 : 0.5);
        const ang = dir[i]! + t * span[i]! + (rand() - 0.5) * P.jitter * 1.6;
        const len = P.baseLength * P.spread * w.rest[via[kk]!]! * (1 + (rand() - 0.5) * P.jitter * 0.4);
        if (!(placed && placed[j])) {
          w.x[j] = w.x[i]! + Math.cos(ang) * len;
          w.y[j] = w.y[i]! + Math.sin(ang) * len;
        }
        dir[j] = ang;
        span[j] = Math.PI * 0.9;
        q[qt++] = j;
      }
    }
  }
}

/* può fermarsi? Non se ha vita propria, se un nodo è in mano, se uno strumento lavora. Conta la deriva netta (vnet), non la velocità dell'istante.
   Più il grafo è freddo, più deriva si perdona: a SLEEP_ALPHA bastano SLEEP_V px/s, poi la soglia sale piano fino a 40 */
export const worldCanRest = (w: World, P: PhysicsConfig): boolean =>
  !alive(P) &&
  w.drag < 0 &&
  !(w.tool && w.tool.k > 0) &&
  ((w.alpha < SLEEP_ALPHA && w.vnet < Math.min(40, SLEEP_V * Math.sqrt(SLEEP_ALPHA / Math.max(w.alpha, 1e-9)))) ||
    w.alpha < 1e-7);

/* la posa: un passo in cui le velocità si spengono; dopo LAND_STEPS il grafo è fermo */
export function worldLand(w: World, dt = G_DT): boolean {
  const k = 0.8;
  const n = w.n;
  for (let i = 0; i < n; i++) {
    w.vx[i] = w.vx[i]! * k;
    w.vy[i] = w.vy[i]! * k;
    w.x[i] = w.x[i]! + w.vx[i]! * dt;
    w.y[i] = w.y[i]! + w.vy[i]! * dt;
  }
  if (++w.land >= LAND_STEPS) {
    w.vx.fill(0);
    w.vy.fill(0);
    w.osc.fill(0);
    w.land = 0;
    w.alpha = 0;
    w.vmax = 0;
    w.vnet = 0;
    w.energy = 0;
    return true;
  }
  return false;
}

/* porta il grafo a posto senza mostrarne la corsa; con tanti nodi si ferma quando il tempo è finito, e il resto si vede */
export function worldSettle(w: World, P: PhysicsConfig, steps: number, budget = 90): boolean {
  const t0 = performance.now();
  w.alpha = 1;
  for (let i = 0; i < steps; i++) {
    worldStep(w, P);
    if ((i & 7) === 7 && performance.now() - t0 > budget) {
      w.alpha = Math.max(0.25, w.alpha);
      return false;
    }
  }
  w.vx.fill(0);
  w.vy.fill(0);
  w.alpha = 0;
  return true;
}

/* i giochi come impulsi (play.ts): cambiano solo le velocità, mai dei nodi fermati */
export function worldShake(w: World, speed: number): void {
  let s = w.rng;
  for (let i = 0; i < w.n; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const a = ((s >>> 0) / 4294967296) * Math.PI * 2;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const k = ((0.5 + (0.5 * (s >>> 0)) / 4294967296) * speed) / Math.sqrt(w.mass[i]!);
    if (w.fixed[i]) continue;
    w.vx[i] = w.vx[i]! + k * Math.cos(a);
    w.vy[i] = w.vy[i]! + k * Math.sin(a);
  }
  w.rng = s;
}

export function worldShock(w: World, x: number, y: number, radius: number, speed: number): void {
  for (let i = 0; i < w.n; i++) {
    if (w.fixed[i]) continue;
    const dx = w.x[i]! - x;
    const dy = w.y[i]! - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1e-6) continue;
    const k = (speed * Math.exp(-d / radius)) / d;
    w.vx[i] = w.vx[i]! + dx * k;
    w.vy[i] = w.vy[i]! + dy * k;
  }
}

/* il nodo più vicino a un punto, entro una distanza: sulla griglia degli urti quando i nodi sono tanti */
export function worldNear(
  w: World,
  x: number,
  y: number,
  reach: number,
  rad: (i: number) => number,
): number {
  let best = -1;
  let bd = reach;
  for (let i = 0; i < w.n; i++) {
    const dx = w.x[i]! - x;
    const dy = w.y[i]! - y;
    if (dx > 60 || dx < -60 || dy > 60 || dy < -60) {
      if (dx * dx + dy * dy > 3600 + reach * reach * 4) continue;
    }
    const d = Math.sqrt(dx * dx + dy * dy) - rad(i);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}
