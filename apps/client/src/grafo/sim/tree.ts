// Albero di Barnes–Hut (portato da `PLAN-ui/graph-sim.js` righe 101–132).
import { DEPTH, LEAF } from "./constants";

export interface QuadTree {
  cx: Float64Array;
  cy: Float64Array;
  hs: Float64Array;
  mx: Float64Array;
  my: Float64Array;
  m: Float64Array;
  kid: Int32Array;
  item: Int32Array;
  cnt: Int32Array;
  ovh: Int32Array;
  ovn: Int32Array;
  stack: Int32Array;
  used: number;
  cap: number;
}

export interface TreeWorld {
  n: number;
  x: Float32Array;
  y: Float32Array;
  mass: Float32Array;
  tree: QuadTree | null;
}

export function treeMake(n: number): QuadTree {
  const c = Math.max(64, n + 16);
  return {
    cx: new Float64Array(c),
    cy: new Float64Array(c),
    hs: new Float64Array(c),
    mx: new Float64Array(c),
    my: new Float64Array(c),
    m: new Float64Array(c),
    kid: new Int32Array(c * 4),
    item: new Int32Array(c * LEAF),
    cnt: new Int32Array(c),
    ovh: new Int32Array(c),
    ovn: new Int32Array(Math.max(1, n)),
    stack: new Int32Array(256),
    used: 0,
    cap: c,
  };
}

export function treeGrow(t: QuadTree): void {
  const c = t.cap * 2;
  const gF = (a: Float64Array, k = 1) => {
    const b = new Float64Array(c * k);
    b.set(a);
    return b;
  };
  const gI = (a: Int32Array, k = 1) => {
    const b = new Int32Array(c * k);
    b.set(a);
    return b;
  };
  t.cx = gF(t.cx);
  t.cy = gF(t.cy);
  t.hs = gF(t.hs);
  t.mx = gF(t.mx);
  t.my = gF(t.my);
  t.m = gF(t.m);
  t.kid = gI(t.kid, 4);
  t.item = gI(t.item, LEAF);
  t.cnt = gI(t.cnt);
  t.ovh = gI(t.ovh);
  t.cap = c;
}

export function treeNode(t: QuadTree, cx: number, cy: number, hs: number): number {
  if (t.used >= t.cap) treeGrow(t);
  const i = t.used++;
  const b = i * 4;
  t.kid[b] = t.kid[b + 1] = t.kid[b + 2] = t.kid[b + 3] = -1;
  t.cnt[i] = 0;
  t.ovh[i] = -1;
  t.m[i] = 0;
  t.mx[i] = 0;
  t.my[i] = 0;
  t.cx[i] = cx;
  t.cy[i] = cy;
  t.hs[i] = hs;
  return i;
}

export function treeAdd(t: QuadTree, w: TreeWorld, i: number, j: number, depth: number): void {
  const x = w.x[j]!;
  const y = w.y[j]!;
  const m = w.mass[j]!;
  for (;;) {
    t.m[i] = t.m[i]! + m;
    t.mx[i] = t.mx[i]! + m * x;
    t.my[i] = t.my[i]! + m * y;
    const b = i * 4;
    if (t.kid[b]! >= 0) {
      i = t.kid[b + ((x >= t.cx[i]! ? 1 : 0) | (y >= t.cy[i]! ? 2 : 0))]!;
      depth++;
      continue;
    }
    const nc = t.cnt[i]!;
    if (nc < LEAF) {
      t.item[i * LEAF + nc] = j;
      t.cnt[i] = nc + 1;
      return;
    }
    if (depth >= DEPTH) {
      t.ovn[j] = t.ovh[i]!;
      t.ovh[i] = j;
      return;
    }
    const hs = t.hs[i]! / 2;
    const cx = t.cx[i]!;
    const cy = t.cy[i]!;
    for (let k = 0; k < 4; k++) {
      const c = treeNode(t, cx + (k & 1 ? hs : -hs), cy + (k & 2 ? hs : -hs), hs);
      t.kid[i * 4 + k] = c;
    }
    t.cnt[i] = 0;
    for (let k = 0; k < nc; k++) {
      const jj = t.item[i * LEAF + k]!;
      treeAdd(
        t,
        w,
        t.kid[i * 4 + ((w.x[jj]! >= cx ? 1 : 0) | (w.y[jj]! >= cy ? 2 : 0))]!,
        jj,
        depth + 1,
      );
    }
    i = t.kid[i * 4 + ((x >= cx ? 1 : 0) | (y >= cy ? 2 : 0))]!;
    depth++;
  }
}

export function treeBuild(w: TreeWorld): QuadTree {
  const t = w.tree || (w.tree = treeMake(w.n));
  const n = w.n;
  const x = w.x;
  const y = w.y;
  t.used = 0;
  if (!n) return t;
  let x0 = x[0]!;
  let x1 = x[0]!;
  let y0 = y[0]!;
  let y1 = y[0]!;
  for (let i = 1; i < n; i++) {
    const a = x[i]!;
    const b = y[i]!;
    if (a < x0) x0 = a;
    else if (a > x1) x1 = a;
    if (b < y0) y0 = b;
    else if (b > y1) y1 = b;
  }
  const root = treeNode(t, (x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2 + 1e-9);
  for (let i = 0; i < n; i++) treeAdd(t, w, root, i, 0);
  for (let c = 0; c < t.used; c++) {
    const m = t.m[c]!;
    if (m > 0) {
      t.mx[c] = t.mx[c]! / m;
      t.my[c] = t.my[c]! / m;
    }
  }
  return t;
}
