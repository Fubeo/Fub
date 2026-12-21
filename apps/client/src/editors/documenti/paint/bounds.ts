// Dove cade una voce della lista di disegno (piano dell'editor Word, T19): il
// rettangolo che la contiene, in punti della pagina. Un tassello dipinge solo
// le voci che lo toccano: senza, ogni tassello rifarebbe la pagina intera, e
// una pagina a densità 2 ha dodici tasselli.
//
// Le lettere non hanno la loro larghezza nella lista: il rettangolo si allarga
// di una misura intera oltre l'ultima lettera e sopra la linea di base, mezza
// sotto. Meglio dipingere una voce in un tassello di troppo che tagliarla.

import type { DisplayItem } from "../engine/display";

/** `[x0, y0, x1, y1]`, in punti della pagina. */
export type Bounds = readonly [number, number, number, number];

const EMPTY: Bounds = [Infinity, Infinity, -Infinity, -Infinity];

const known = new WeakMap<DisplayItem, Bounds>();

function union(a: Bounds, b: Bounds): Bounds {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

function grow([x0, y0, x1, y1]: Bounds, by: number): Bounds {
  return [x0 - by, y0 - by, x1 + by, y1 + by];
}

/** Le voci insieme; vuoto se non ce ne sono. */
export function boundsOfAll(items: readonly DisplayItem[]): Bounds {
  let all = EMPTY;
  for (const item of items) all = union(all, itemBounds(item));
  return all;
}

/** Il rettangolo `b` passato per la matrice `m` di Canvas2D. */
function transformed(b: Bounds, [a, bb, c, d, e, f]: readonly [number, number, number, number, number, number]): Bounds {
  if (!(b[0] <= b[2] && b[1] <= b[3])) return EMPTY;
  let out = EMPTY;
  for (const [x, y] of [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]] as const) {
    const px = a * x + c * y + e;
    const py = bb * x + d * y + f;
    out = union(out, [px, py, px, py]);
  }
  return out;
}

function compute(item: DisplayItem): Bounds {
  switch (item.k) {
    case "g": {
      let out = EMPTY;
      for (const [x, y] of item.cl) out = union(out, [x, y, x, y]);
      const z = Math.max(0, item.z) * Math.max(1, item.xs ?? 1);
      return [out[0] - z * 0.5, out[1] - z * 1.25, out[2] + z * 1.5, out[3] + z * 0.6];
    }
    case "o": {
      const [x, y, w, h] = item.r;
      return grow(transformed([x, y, x + w, y + h], item.m), 1);
    }
    case "f":
    case "m": {
      const [x, y, w, h] = item.r;
      return [Math.min(x, x + w), Math.min(y, y + h), Math.max(x, x + w), Math.max(y, y + h)];
    }
    case "l": {
      const [x0, y0, x1, y1] = item.p;
      return grow([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)], Math.max(0, item.w) / 2 + 1);
    }
    case "i": {
      let out = EMPTY;
      for (const [x, y] of item.p) out = union(out, [x, y, x, y]);
      return grow(out, Math.max(0, item.w) + 1);
    }
    case "p": {
      let out = EMPTY;
      for (const seg of item.s) for (let i = 1; i + 1 < seg.length; i += 2) out = union(out, [seg[i]!, seg[i + 1]!, seg[i]!, seg[i + 1]!]);
      return grow(out, item.sc === undefined ? 1 : Math.max(0, item.w ?? 0) / 2 + 1);
    }
    case "t":
      return transformed(boundsOfAll(item.d), item.m);
    case "x": {
      const [x, y, w, h] = item.r;
      const inner = boundsOfAll(item.d);
      return [Math.max(x, inner[0]), Math.max(y, inner[1]), Math.min(x + w, inner[2]), Math.min(y + h, inner[3])];
    }
  }
}

/** Il rettangolo di una voce, ricordato per l'oggetto della lista. */
export function itemBounds(item: DisplayItem): Bounds {
  let b = known.get(item);
  if (b === undefined) {
    b = compute(item);
    known.set(item, b);
  }
  return b;
}

/** Vero se i due rettangoli si toccano. Un rettangolo con un NaN si dipinge. */
export function touches(a: Bounds, b: Bounds): boolean {
  return !(a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]);
}
