// Passo implicito del motore del grafo (portato da `PLAN-ui/graph-sim.js` righe 259–301).
import { A_MAX, ANNEAL, ANNEAL_FLOOR, GAMMA, G_DT, QUIET, SLEEP_WIN, THERMO } from "./constants";
import { collide, forces } from "./forces";
import { alive, type PhysicsConfig } from "./presets";
import { clampN, type World } from "./world";

export function worldStep(w: World, P: PhysicsConfig, dt = G_DT): void {
  const n = w.n;
  const x = w.x;
  const y = w.y;
  const vx = w.vx;
  const vy = w.vy;
  const fx = w.fx;
  const fy = w.fy;
  const ox = w.ox;
  const oy = w.oy;
  const osc = w.osc;
  const hot = alive(P);
  const drag = w.drag;
  const g1 = GAMMA * dt;
  const g2 = GAMMA * dt * dt;
  forces(w, P, dt);
  const heat = hot || w.alpha >= ANNEAL ? 1 : w.alpha / ANNEAL;
  const fr = Math.pow(P.friction * (ANNEAL_FLOOR + (1 - ANNEAL_FLOOR) * heat), dt * 60);
  const maxV = P.maxSpeed;
  const maxV2 = maxV * maxV;
  const vT = P.temperature;
  const keep = vT > 0 ? 1 - THERMO * dt : 1;
  const kick = vT > 0 ? Math.sqrt(2 * THERMO * dt * 12) * vT * Math.SQRT1_2 : 0;
  const damp = vT === 0;
  let s = w.rng;
  let e = 0;
  let free = 0;
  for (let i = 0; i < n; i++) {
    ox[i] = x[i]!;
    oy[i] = y[i]!;
    if (i === drag) {
      const lim = 4000 * dt;
      const mx = clampN(w.px - x[i]!, -lim, lim);
      const my = clampN(w.py - y[i]!, -lim, lim);
      vx[i] = mx / dt;
      vy[i] = my / dt;
      x[i] = w.px;
      y[i] = w.py;
      continue;
    }
    if (w.fixed[i]) {
      vx[i] = 0;
      vy[i] = 0;
      continue;
    }
    let ax = fx[i]!;
    let ay = fy[i]!;
    const a2 = ax * ax + ay * ay;
    if (!(a2 < A_MAX * A_MAX)) {
      const q = a2 > 0 && a2 < Infinity ? A_MAX / Math.sqrt(a2) : 0;
      ax *= q;
      ay *= q;
    }
    const bx = dt * ax;
    const by = dt * ay;
    const mxx = 1 + g1 * w.cxx[i]! + g2 * w.kxx[i]!;
    const mxy = g1 * w.cxy[i]! + g2 * w.kxy[i]!;
    const myy = 1 + g1 * w.cyy[i]! + g2 * w.kyy[i]!;
    const det = mxx * myy - mxy * mxy;
    let u = vx[i]! + (myy * bx - mxy * by) / det;
    let v = vy[i]! + (mxx * by - mxy * bx) / det;
    if (kick > 0) {
      const im = 1 / Math.sqrt(w.mass[i]!);
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      u = u * keep + kick * im * ((s >>> 0) / 4294967296 - 0.5);
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      v = v * keep + kick * im * ((s >>> 0) / 4294967296 - 0.5);
    }
    u *= fr;
    v *= fr;
    if (damp && osc[i]! > 2.5) {
      const q = 1 / (osc[i]! - 0.5);
      u *= q;
      v *= q;
    }
    const v2 = u * u + v * v;
    if (v2 > maxV2) {
      const q = maxV / Math.sqrt(v2);
      u *= q;
      v *= q;
    }
    if (u !== u || v !== v) {
      u = 0;
      v = 0;
    }
    e += w.mass[i]! * (u * u + v * v);
    free++;
    vx[i] = u;
    vy[i] = v;
    x[i] = x[i]! + u * dt;
    y[i] = y[i]! + v * dt;
  }
  w.rng = s;
  if (P.collisions && n > 1) collide(w, P, dt);
  const ddx = w.dx;
  const ddy = w.dy;
  let vm = 0;
  for (let i = 0; i < n; i++) {
    let ax = x[i]! - ox[i]!;
    let ay = y[i]! - oy[i]!;
    const flip = ax * ax + ay * ay > 1e-4 && ax * ddx[i]! + ay * ddy[i]! < 0;
    osc[i] = flip ? Math.min(osc[i]! + 1, 12) : osc[i]! * 0.5;
    if (damp && osc[i]! > 2.5 && i !== drag) {
      const q = 1 / (osc[i]! - 0.5);
      ax *= q;
      ay *= q;
      x[i] = ox[i]! + ax;
      y[i] = oy[i]! + ay;
    }
    const d2 = ax * ax + ay * ay;
    if (d2 > vm && i !== drag) vm = d2;
    ddx[i] = ax;
    ddy[i] = ay;
  }
  if (++w.win >= SLEEP_WIN) {
    const nx = w.nx;
    const ny = w.ny;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const ax = x[i]! - nx[i]!;
      const ay = y[i]! - ny[i]!;
      const d2 = ax * ax + ay * ay;
      if (d2 > m && i !== drag) m = d2;
      nx[i] = x[i]!;
      ny[i] = y[i]!;
    }
    w.vnet = Math.sqrt(m) / (SLEEP_WIN * dt);
    w.win = 0;
  }
  w.alpha *= Math.pow(P.cooling, dt * 60);
  w.energy = n ? (0.5 * e) / n : 0;
  w.t2 = free ? e / free : 0;
  w.quiet = w.energy < QUIET ? w.quiet + 1 : 0;
  w.vmax = Math.min(Math.sqrt(vm) / dt, maxV);
  w.tick++;
}
