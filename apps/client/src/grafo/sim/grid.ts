// Griglia dei vicini (portata da `PLAN-ui/graph-sim.js` righe 93–99).

export interface NeighborGrid {
  head: Int32Array;
  next: Int32Array;
  cx: Int32Array;
  cy: Int32Array;
  mask: number;
  cell: number;
}

export interface GridCoords {
  n: number;
  x: Float32Array;
  y: Float32Array;
}

export function gridMake(n: number): NeighborGrid {
  let d = 4;
  while (d < 2 * n) d <<= 1;
  return {
    head: new Int32Array(d).fill(-1),
    next: new Int32Array(Math.max(1, n)),
    cx: new Int32Array(Math.max(1, n)),
    cy: new Int32Array(Math.max(1, n)),
    mask: d - 1,
    cell: 0,
  };
}

export const cellHash = (g: NeighborGrid, cx: number, cy: number): number =>
  (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & g.mask;

export function gridFill(g: NeighborGrid, w: GridCoords, cell: number): void {
  g.head.fill(-1);
  g.cell = cell;
  const x = w.x;
  const y = w.y;
  const inv = 1 / cell;
  for (let i = 0; i < w.n; i++) {
    const cx = Math.floor(x[i]! * inv);
    const cy = Math.floor(y[i]! * inv);
    const h = cellHash(g, cx, cy);
    g.cx[i] = cx;
    g.cy[i] = cy;
    g.next[i] = g.head[h]!;
    g.head[h] = i;
  }
}
