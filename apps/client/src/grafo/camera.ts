// Camera del grafo: limiti, inquadratura, coordinate mondo e ridimensionamento (portati da `PLAN-ui/graph.js`, T10).
import type { DrawScene, PathLayer } from "./paint/types";
import { alive, clampN } from "./sim";

export interface Camera {
  x: number;
  y: number;
  k: number;
}

export function graphBounds(
  scene: Pick<DrawScene, "w" | "conf">,
  path: PathLayer | null = null,
): [number, number, number, number] {
  if (path && path.frame) {
    const P = path.ix();
    if (P) return path.bounds(P);
  }
  const w = scene.w;
  const n = w.n;
  if (n === 0) return [-60, -60, 60, 60];
  if (n > 8 && alive(scene.conf.physics)) {
    let mx = 0;
    let my = 0;
    let qx = 0;
    let qy = 0;
    for (let i = 0; i < n; i++) {
      mx += w.x[i]!;
      my += w.y[i]!;
    }
    mx /= n;
    my /= n;
    for (let i = 0; i < n; i++) {
      qx += (w.x[i]! - mx) ** 2;
      qy += (w.y[i]! - my) ** 2;
    }
    const hx = Math.sqrt(qx / n) * 2.4 + 30;
    const hy = Math.sqrt(qy / n) * 2.4 + 30;
    return [mx - hx, my - hy, mx + hx, my + hy];
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const r = w.r[i]!;
    if (w.x[i]! - r < x0) x0 = w.x[i]! - r;
    if (w.x[i]! + r > x1) x1 = w.x[i]! + r;
    if (w.y[i]! - r < y0) y0 = w.y[i]! - r;
    if (w.y[i]! + r + 18 > y1) y1 = w.y[i]! + r + 18;
  }
  return [x0, y0, x1, y1];
}

export function fitOf(
  bounds: readonly [number, number, number, number],
  W: number,
  H: number,
): Camera {
  const [x0, y0, x1, y1] = bounds;
  const k = clampN(
    Math.min((W - 150) / Math.max(x1 - x0, 60), (H - 150) / Math.max(y1 - y0, 60)),
    0.02,
    1.5,
  );
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + 12 / k, k };
}

export function toWorld(
  cam: Camera,
  W: number,
  H: number,
  x: number,
  y: number,
): [number, number] {
  return [cam.x + (x - W / 2) / cam.k, cam.y + (y - H / 2) / cam.k];
}

export function scaleCameraForWidth(cam: Camera, oldW: number, newW: number): Camera {
  if (oldW <= 0 || newW <= 0 || oldW === newW) return cam;
  return { ...cam, k: clampN(cam.k * (newW / oldW), 0.02, 3) };
}
