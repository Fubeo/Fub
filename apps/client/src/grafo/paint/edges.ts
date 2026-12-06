// Curve dei legami e punte a pennino (portate da `PLAN-ui/graph.js` righe 142–154, T8).
import { clampN } from "../sim";
import type { DrawScene } from "./types";

export const EG = new Float64Array(8);

export function edgeGeom(
  scene: Pick<DrawScene, "w" | "sx" | "sy" | "rr">,
  e: number,
  bendK: number,
  sway: number,
  pad: number,
): number {
  const w = scene.w;
  const a = w.ea[e]!;
  const d = w.eb[e]!;
  const x1 = scene.sx[a]!;
  const y1 = scene.sy[a]!;
  const x2 = scene.sx[d]!;
  const y2 = scene.sy[d]!;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const ra = scene.rr[a]! + 2.5;
  const rd = scene.rr[d]! + pad;
  if (len < ra + rd + 5) return 0;
  const bend =
    Math.min(18, len * 0.09) * bendK +
    (sway ? clampN((((w.vx[a]! + w.vx[d]!) * -dy + (w.vy[a]! + w.vy[d]!) * dx) / len) * sway, -14, 14) : 0);
  const cx = (x1 + x2) / 2 - (dy / len) * bend;
  const cy = (y1 + y2) / 2 + (dx / len) * bend;
  let ux = cx - x1;
  let uy = cy - y1;
  let ul = Math.hypot(ux, uy) || 1;
  EG[0] = x1 + (ux / ul) * ra;
  EG[1] = y1 + (uy / ul) * ra;
  ux = x2 - cx;
  uy = y2 - cy;
  ul = Math.hypot(ux, uy) || 1;
  EG[6] = ux / ul;
  EG[7] = uy / ul;
  EG[4] = x2 - EG[6] * rd;
  EG[5] = y2 - EG[7] * rd;
  EG[2] = cx;
  EG[3] = cy;
  return len;
}

export const HEAD_L = 7.5;
export const HEAD_W = 2.8;
export const HEAD_N = 2.3;

export function arrowHead(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  tx: number,
  ty: number,
  s: number,
): void {
  const L = HEAD_L * s;
  const W = HEAD_W * s;
  const bx = x - tx * L;
  const by = y - ty * L;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(bx - ty * W, by + tx * W);
  c.lineTo(x - tx * (L - HEAD_N * s), y - ty * (L - HEAD_N * s));
  c.lineTo(bx + ty * W, by - tx * W);
  c.closePath();
  c.fill();
}
