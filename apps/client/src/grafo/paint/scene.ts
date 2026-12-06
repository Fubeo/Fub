// Aiuti di lettura sulla scena del grafo (portati da `PLAN-ui/graph.js` righe 49, 97–98, 116–131, T8).
import { clampN } from "../sim";
import { nodeStyleOf } from "./styles";
import type { DrawScene, NodeKind, NodeMeta, NodeStyle, PathLayer } from "./types";

export const baseR = (kind: NodeKind, deg: number, c = 1): number =>
  kind === "note" ? 4.5 + Math.min(9.5 * Math.max(1, c), Math.sqrt(deg) * 1.7 * c) : kind === "ghost" ? 5 : 3.8;

export const zf = (scene: Pick<DrawScene, "cam">): number => clampN(scene.cam.k, 0.8, 1.6);

export function drawR(
  scene: Pick<DrawScene, "meta" | "w" | "conf" | "cam">,
  i: number,
  st: NodeStyle = nodeStyleOf(scene.conf.nodeStyle),
): number {
  const m = scene.meta[i]!;
  return (
    Math.max(st.min && m.kind === "note" ? st.min : 0, scene.w.r[i]! * st.scale) *
    scene.conf.graphics.nodeSize *
    zf(scene)
  );
}

export function nodeColor(
  scene: Pick<DrawScene, "C">,
  m: Pick<NodeMeta, "id" | "g">,
  seedId: string | null,
): string {
  if (seedId !== null && m.id === seedId) return scene.C.accent;
  if (m.g >= 0) return scene.C.g[m.g % 8] ?? scene.C.node;
  return scene.C.node;
}

export const centre = (scene: Pick<DrawScene, "hover" | "focus" | "sel">): number =>
  scene.hover >= 0 ? scene.hover : scene.focus >= 0 ? scene.focus : scene.sel;

export function hlSync(scene: Pick<DrawScene, "hover" | "focus" | "sel" | "hl">): void {
  const c = centre(scene);
  let has = false;
  for (const h of scene.hl) {
    h.to = h.i === c ? 1 : 0;
    if (h.i === c) has = true;
  }
  if (c >= 0 && !has) scene.hl.push({ i: c, v: 0, to: 1 });
}

export const otherEnd = (scene: Pick<DrawScene, "w">, e: number, i: number): number =>
  scene.w.ea[e] === i ? scene.w.eb[e]! : scene.w.ea[e]!;

export function nearSync(scene: Pick<DrawScene, "near" | "hl" | "w" | "adjO" | "adjE">): void {
  const m = scene.near;
  m.clear();
  for (const h of scene.hl) {
    if (h.i >= scene.w.n) continue;
    if ((m.get(h.i) || 0) < h.v) m.set(h.i, h.v);
    const start = scene.adjO[h.i] ?? 0;
    const end = scene.adjO[h.i + 1] ?? start;
    for (let q = start; q < end; q++) {
      const j = otherEnd(scene, scene.adjE[q]!, h.i);
      if ((m.get(j) || 0) < h.v) m.set(j, h.v);
    }
  }
}

export function matchSet(
  scene: Pick<DrawScene, "q" | "only" | "meta">,
  path: PathLayer | null = null,
): ReadonlySet<number> | null {
  if (path) {
    const gp = path.ix();
    if (gp) return gp.set;
  }
  const q = scene.q.trim().toLowerCase();
  if (scene.only === null && !q) return null;
  const s = new Set<number>();
  scene.meta.forEach((m, i) => {
    if ((scene.only === null || m.g === scene.only) && (!q || m.t.toLowerCase().includes(q))) {
      s.add(i);
    }
  });
  return s;
}
