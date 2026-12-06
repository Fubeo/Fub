// Disposizione ad anelli del grafo locale (portato da `PLAN-ui/vicini.js`, T9).
import type { Walk } from "./walk";

const TAU = Math.PI * 2;

export interface RingLayout {
  pos: Map<string, [number, number]>;
  D: number;
  radii: [number, number][];
  cx: number;
  cy: number;
}

export function layoutRings(
  walk: Walk,
  W: number,
  H: number,
  title: (id: string) => string,
): RingLayout {
  const seed = walk.seed;
  const rings: string[][] = [];
  for (const [id, k] of walk.d) {
    (rings[k] ??= []).push(id);
  }
  const D = Math.max(0, rings.length - 1);
  const cx = W / 2;
  const cy = H / 2;
  const Rx = Math.max(40, W / 2 - 34);
  const Ry = Math.max(40, Math.min(H / 2 - 30, Rx * 1.45));
  const ang = new Map<string, number>([[seed, -Math.PI / 2]]);
  const pos = new Map<string, [number, number]>([[seed, [cx, cy]]]);
  const radii: [number, number][] = [];
  const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
  const byTitle = (a: string, b: string) =>
    title(a).localeCompare(title(b), "it") || (a < b ? -1 : a > b ? 1 : 0);

  for (let k = 1; k <= D; k++) {
    const l = rings[k] ?? [];
    const n = l.length;
    const f = D === 1 ? 0.74 : 0.3 + 0.7 * (k / D);
    const rx = Rx * f;
    const ry = Ry * f;
    let off = -Math.PI / 2;
    if (k > 1 && n > 0) {
      const parentAngle = (id: string) => {
        const p = walk.via.get(id);
        return p !== undefined ? ang.get(p) : undefined;
      };
      l.sort((a, b) => {
        const aa = parentAngle(a);
        const ab = parentAngle(b);
        if (aa === undefined && ab === undefined) return byTitle(a, b);
        if (aa === undefined) return 1;
        if (ab === undefined) return -1;
        return wrap(aa + Math.PI / 2) - wrap(ab + Math.PI / 2) || byTitle(a, b);
      });
      let s = 0;
      let c = 0;
      l.forEach((id, j) => {
        const pa = parentAngle(id) ?? -Math.PI / 2;
        const t = pa - (j / n) * TAU;
        s += Math.sin(t);
        c += Math.cos(t);
      });
      off = Math.atan2(s, c);
    } else {
      l.sort(byTitle);
    }
    radii.push([rx, ry]);
    l.forEach((id, j) => {
      const a = off + (j / n) * TAU;
      ang.set(id, a);
      pos.set(id, [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    });
  }
  return { pos, D, radii, cx, cy };
}
