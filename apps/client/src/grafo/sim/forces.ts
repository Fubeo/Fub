// Forze e urti del grafo (portati da `PLAN-ui/graph-sim.js` righe 134–258 e 307–328).
import {
  BOUNCE_MIN,
  CLEAR_ALPHA,
  CONTACT_GAP,
  CONTACT_K,
  EDGE_CLEAR,
  EDGE_PUSH,
  FWD,
  G_MIN,
  LEAF,
  ORPHAN_G,
  PERSONAL,
  PERSONAL_PUSH,
  REP_REF,
  REST_GAP,
  TIME_SCALE,
} from "./constants";
import { cellHash, gridFill } from "./grid";
import { alive, type PhysicsConfig } from "./presets";
import { treeBuild } from "./tree";
import type { World } from "./world";

export function forces(w: World, P: PhysicsConfig, dt: number): void {
  const n = w.n;
  const x = w.x;
  const y = w.y;
  const vx = w.vx;
  const vy = w.vy;
  const fx = w.fx;
  const fy = w.fy;
  const mass = w.mass;
  const rad = w.r;
  const L0 = P.baseLength * P.spread;
  const hot = alive(P);
  const kxx = w.kxx;
  const kxy = w.kxy;
  const kyy = w.kyy;
  const cxx = w.cxx;
  const cxy = w.cxy;
  const cyy = w.cyy;
  fx.fill(0);
  fy.fill(0);
  kxy.fill(0);
  cxx.fill(0);
  cxy.fill(0);
  cyy.fill(0);

  const rep = (P.repulsion * P.spread * P.spread * TIME_SCALE) / REP_REF;
  const every = w.eco + 1;
  const fresh = w.tick % every === 0;
  if (rep > 0 && !fresh) {
    fx.set(w.rx);
    fy.set(w.ry);
  } else if (rep > 0 && n > 400) {
    const th = P.theta * (1 + 0.15 * w.eco);
    const t = treeBuild(w);
    const th2 = th * th;
    const st = t.stack;
    const kid = t.kid;
    const tm = t.m;
    const tmx = t.mx;
    const tmy = t.my;
    const ths = t.hs;
    const tcx = t.cx;
    const tcy = t.cy;
    const item = t.item;
    const cnt = t.cnt;
    for (let q = 0; q < n; q++) {
      const qx = x[q]!;
      const qy = y[q]!;
      let ax = 0;
      let ay = 0;
      let sp = 0;
      st[sp++] = 0;
      while (sp > 0) {
        const i = st[--sp]!;
        const b = i * 4;
        if (kid[b]! < 0) {
          for (let k = i * LEAF, e = k + cnt[i]!; k < e; k++) {
            const j = item[k]!;
            if (j === q) continue;
            const dx = x[j]! - qx;
            const dy = y[j]! - qy;
            const d2 = dx * dx + dy * dy;
            if (d2 < 1e-4) continue;
            const s = (rep * mass[j]!) / Math.sqrt((d2 + 64) * d2);
            ax -= s * dx;
            ay -= s * dy;
          }
          for (let o = t.ovh[i]!; o >= 0; o = t.ovn[o]!) {
            if (o === q) continue;
            const dx = x[o]! - qx;
            const dy = y[o]! - qy;
            const d2 = dx * dx + dy * dy;
            if (d2 < 1e-4) continue;
            const s = (rep * mass[o]!) / Math.sqrt((d2 + 64) * d2);
            ax -= s * dx;
            ay -= s * dy;
          }
          continue;
        }
        const kq = (qx >= tcx[i]! ? 1 : 0) | (qy >= tcy[i]! ? 2 : 0);
        for (let k = 0; k < 4; k++) {
          const c = kid[b + k]!;
          const m = tm[c]!;
          if (m === 0) continue;
          if (k !== kq) {
            const dx = tmx[c]! - qx;
            const dy = tmy[c]! - qy;
            const d2 = dx * dx + dy * dy;
            const side = 2 * ths[c]!;
            if (side * side < th2 * d2) {
              const s = (rep * m) / Math.sqrt((d2 + 64) * d2);
              ax -= s * dx;
              ay -= s * dy;
              continue;
            }
          }
          st[sp++] = c;
        }
      }
      fx[q] = ax;
      fy[q] = ay;
    }
  } else if (rep > 0) {
    for (let i = 0; i < n; i++) {
      const xi = x[i]!;
      const yi = y[i]!;
      const mi = mass[i]!;
      let ax = 0;
      let ay = 0;
      for (let j = i + 1; j < n; j++) {
        let dx = x[j]! - xi;
        let dy = y[j]! - yi;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1e-4) {
          dx = 0.5 + (i % 3) * 0.1;
          dy = 0.5 - (j % 3) * 0.1;
          d2 = dx * dx + dy * dy;
        }
        const s = rep / Math.sqrt((d2 + 64) * d2);
        const sj = s * mass[j]!;
        const si = s * mi;
        ax -= sj * dx;
        ay -= sj * dy;
        fx[j] = fx[j]! + si * dx;
        fy[j] = fy[j]! + si * dy;
      }
      fx[i] = fx[i]! + ax;
      fy[i] = fy[i]! + ay;
    }
  }
  // Anche a passo pieno: il passo può allungarsi al tick dopo, che riusa questa.
  if (fresh) {
    w.rx.set(fx);
    w.ry.set(fy);
  }

  const k = P.springStiffness * TIME_SCALE;
  const g = Math.max(P.gravity, G_MIN) * TIME_SCALE;
  const sw = P.swirl;
  const R0 = L0 * 4;
  for (let i = 0; i < n; i++) {
    const gi = w.deg[i] === 0 ? g * ORPHAN_G : g;
    let ax = -gi * (x[i]! + dt * vx[i]!);
    let ay = -gi * (y[i]! + dt * vy[i]!);
    if (sw !== 0) {
      const s = sw / (1 + Math.sqrt(x[i]! * x[i]! + y[i]! * y[i]!) / R0);
      ax += 2 * (-s * y[i]! - vx[i]!);
      ay += 2 * (s * x[i]! - vy[i]!);
    }
    fx[i] = fx[i]! + ax;
    fy[i] = fy[i]! + ay;
    kxx[i] = gi;
    kyy[i] = gi;
  }

  const zeta2 = P.springDamping * 2 * Math.sqrt(k);
  for (let e = 0; e < w.m; e++) {
    const i = w.ea[e]!;
    const j = w.eb[e]!;
    const mi = mass[i]!;
    const mj = mass[j]!;
    const sf = w.soft[e] ? 0.5 : 1;
    let dx = x[i]! - x[j]!;
    let dy = y[i]! - y[j]!;
    let d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1e-9) {
      dx = 0.5 + (e % 3) * 0.1;
      dy = 0.5 - (e % 3) * 0.1;
      d = Math.sqrt(dx * dx + dy * dy);
    }
    const ux = dx / d;
    const uy = dy / d;
    const L = Math.max(L0 * w.rest[e]!, rad[i]! + rad[j]! + REST_GAP);
    const ks = k * sf;
    const c = zeta2 * w.mu[e]! * sf;
    const rvx = vx[i]! - vx[j]!;
    const rvy = vy[i]! - vy[j]!;
    const vrel = rvx * ux + rvy * uy;
    const kt = d > L ? ks * (1 - L / d) : 0;
    const kr = ks - kt;
    const f = ks * (d - L) + (c + dt * kr) * vrel;
    const gx = f * ux + dt * kt * (rvx - vrel * ux);
    const gy = f * uy + dt * kt * (rvy - vrel * uy);
    const uxx = ux * ux;
    const uxy = ux * uy;
    const uyy = uy * uy;
    fx[i] = fx[i]! - gx / mi;
    fy[i] = fy[i]! - gy / mi;
    fx[j] = fx[j]! + gx / mj;
    fy[j] = fy[j]! + gy / mj;
    kxx[i] = kxx[i]! + (kt + kr * uxx) / mi;
    kxy[i] = kxy[i]! + (kr * uxy) / mi;
    kyy[i] = kyy[i]! + (kt + kr * uyy) / mi;
    cxx[i] = cxx[i]! + (c * uxx) / mi;
    cxy[i] = cxy[i]! + (c * uxy) / mi;
    cyy[i] = cyy[i]! + (c * uyy) / mi;
    kxx[j] = kxx[j]! + (kt + kr * uxx) / mj;
    kxy[j] = kxy[j]! + (kr * uxy) / mj;
    kyy[j] = kyy[j]! + (kt + kr * uyy) / mj;
    cxx[j] = cxx[j]! + (c * uxx) / mj;
    cxy[j] = cxy[j]! + (c * uxy) / mj;
    cyy[j] = cyy[j]! + (c * uyy) / mj;
  }

  const R = PERSONAL * L0;
  const near = n <= 2500 ? R : 0;
  const cell = Math.max(near, 2 * w.rmax + CONTACT_GAP);
  if (n > 1) {
    const gr = w.grid;
    const push = PERSONAL_PUSH * TIME_SCALE;
    const kp = push / R;
    const cell2 = cell * cell;
    const hard = P.collisions;
    gridFill(gr, w, cell);
    const head = gr.head;
    const next = gr.next;
    const gx = gr.cx;
    const gy = gr.cy;
    const still = w.fixed;
    const held = w.drag;
    if (held >= 0) still[held] = still[held]! | 2;
    for (let i = 0; i < n; i++) {
      const cxi = gx[i]!;
      const cyi = gy[i]!;
      const xi = x[i]!;
      const yi = y[i]!;
      for (let o = 0; o < 10; o += 2) {
        const cx = cxi + FWD[o]!;
        const cy = cyi + FWD[o + 1]!;
        for (let j = head[cellHash(gr, cx, cy)]!; j >= 0; j = next[j]!) {
          if ((o === 0 && j >= i) || gx[j] !== cx || gy[j] !== cy) continue;
          let dx = x[j]! - xi;
          let dy = y[j]! - yi;
          let d2 = dx * dx + dy * dy;
          if (d2 >= cell2) continue;
          if (d2 < 1e-4) {
            dx = 0.5 + (i % 3) * 0.1;
            dy = 0.5 - (j % 3) * 0.1;
            d2 = dx * dx + dy * dy;
          }
          const d = Math.sqrt(d2);
          const touch = hard ? rad[i]! + rad[j]! + CONTACT_GAP : 0;
          if (d >= near && d >= touch) continue;
          const ux = dx / d;
          const uy = dy / d;
          const vr = (vx[j]! - vx[i]!) * ux + (vy[j]! - vy[i]!) * uy;
          let ai = 0;
          let aj = 0;
          let qi = 0;
          let qj = 0;
          if (d < near) {
            const a = Math.max(0, (push * (R - d - dt * vr)) / R);
            ai = a;
            aj = a;
            qi = kp;
            qj = kp;
          }
          if (d < touch) {
            const mi = still[i] ? 1e9 : mass[i]!;
            const mj = still[j] ? 1e9 : mass[j]!;
            const wi = mj / (mi + mj);
            const wj = mi / (mi + mj);
            const a = Math.max(0, CONTACT_K * (touch - d - dt * vr));
            ai += a * wi;
            aj += a * wj;
            qi += CONTACT_K * wi;
            qj += CONTACT_K * wj;
          }
          fx[i] = fx[i]! - ai * ux;
          fy[i] = fy[i]! - ai * uy;
          fx[j] = fx[j]! + aj * ux;
          fy[j] = fy[j]! + aj * uy;
          const uxx = ux * ux;
          const uxy = ux * uy;
          const uyy = uy * uy;
          kxx[i] = kxx[i]! + qi * uxx;
          kxy[i] = kxy[i]! + qi * uxy;
          kyy[i] = kyy[i]! + qi * uyy;
          kxx[j] = kxx[j]! + qj * uxx;
          kxy[j] = kxy[j]! + qj * uxy;
          kyy[j] = kyy[j]! + qj * uyy;
        }
      }
    }
    if (held >= 0) still[held] = still[held]! & 1;

    const clear = hot || w.alpha >= CLEAR_ALPHA ? 0 : (CLEAR_ALPHA - w.alpha) / CLEAR_ALPHA;
    if (clear > 0 && k > 0 && n <= 2500) {
      const Rc = EDGE_CLEAR * L0;
      const pe = EDGE_PUSH * TIME_SCALE * clear;
      const inv = 1 / cell;
      for (let e = 0; e < w.m; e++) {
        const a = w.ea[e]!;
        const b = w.eb[e]!;
        const ax = x[a]!;
        const ay = y[a]!;
        const ex = x[b]! - ax;
        const ey = y[b]! - ay;
        const L2 = ex * ex + ey * ey;
        if (L2 < 1e-6) continue;
        const cx0 = Math.floor((Math.min(ax, x[b]!) - Rc) * inv);
        const cx1 = Math.floor((Math.max(ax, x[b]!) + Rc) * inv);
        const cy0 = Math.floor((Math.min(ay, y[b]!) - Rc) * inv);
        const cy1 = Math.floor((Math.max(ay, y[b]!) + Rc) * inv);
        if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 256) continue;
        for (let cy = cy0; cy <= cy1; cy++) {
          for (let cx = cx0; cx <= cx1; cx++) {
            for (let i = head[cellHash(gr, cx, cy)]!; i >= 0; i = next[i]!) {
              if (i === a || i === b || gx[i] !== cx || gy[i] !== cy) continue;
              const t = ((x[i]! - ax) * ex + (y[i]! - ay) * ey) / L2;
              if (t <= 0 || t >= 1) continue;
              const dx = x[i]! - (ax + t * ex);
              const dy = y[i]! - (ay + t * ey);
              const d2 = dx * dx + dy * dy;
              if (d2 >= Rc * Rc || d2 < 1e-9) continue;
              const d = Math.sqrt(d2);
              const f = (pe * (Rc - d)) / (Rc * d);
              fx[i] = fx[i]! + f * dx;
              fy[i] = fy[i]! + f * dy;
              fx[a] = fx[a]! - f * dx * (1 - t);
              fy[a] = fy[a]! - f * dy * (1 - t);
              fx[b] = fx[b]! - f * dx * t;
              fy[b] = fy[b]! - f * dy * t;
            }
          }
        }
      }
    }
  }

  const T = w.tool;
  if (T && T.k > 0) {
    const R2 = T.r * T.r;
    const soft2 = (T.r * 0.15) ** 2;
    let s = w.rng;
    for (let i = 0; i < n; i++) {
      if (w.fixed[i]) continue;
      const dx = T.x - x[i]!;
      const dy = T.y - y[i]!;
      const d2 = dx * dx + dy * dy;
      if (d2 >= R2) continue;
      const fall = (1 - Math.sqrt(d2) / T.r) ** 2;
      const q = (T.k * fall) / Math.sqrt(d2 + soft2);
      if (T.kind === "magnet") {
        fx[i] = fx[i]! + q * dx - 6 * fall * vx[i]!;
        fy[i] = fy[i]! + q * dy - 6 * fall * vy[i]!;
      } else if (T.kind === "blow") {
        fx[i] = fx[i]! - q * dx;
        fy[i] = fy[i]! - q * dy;
      } else if (T.kind === "stir") {
        fx[i] = fx[i]! + q * dy * 0.9 + q * dx * 0.12;
        fy[i] = fy[i]! - q * dx * 0.9 - q * dy * 0.12;
      } else if (T.kind === "heat") {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        const u = (s >>> 0) / 4294967296 - 0.5;
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        const v = (s >>> 0) / 4294967296 - 0.5;
        fx[i] = fx[i]! + T.k * 14 * fall * u;
        fy[i] = fy[i]! + T.k * 14 * fall * v;
      } else if (T.kind === "ice") {
        fx[i] = fx[i]! - 9 * fall * vx[i]!;
        fy[i] = fy[i]! - 9 * fall * vy[i]!;
      }
    }
    w.rng = s;
  }
}

export function collide(w: World, P: PhysicsConfig, dt: number): void {
  const n = w.n;
  const x = w.x;
  const y = w.y;
  const vx = w.vx;
  const vy = w.vy;
  const r = w.r;
  const mass = w.mass;
  const fixed = w.fixed;
  const gr = w.grid;
  const bounce = P.bounce;
  const drag = w.drag;
  gridFill(gr, w, 2 * w.rmax + CONTACT_GAP);
  const head = gr.head;
  const next = gr.next;
  const gx = gr.cx;
  const gy = gr.cy;
  for (let i = 0; i < n; i++) {
    const cxi = gx[i]!;
    const cyi = gy[i]!;
    const ri = r[i]!;
    const mi = mass[i]!;
    const movI = !fixed[i] && i !== drag;
    for (let o = 0; o < 10; o += 2) {
      const cx = cxi + FWD[o]!;
      const cy = cyi + FWD[o + 1]!;
      for (let j = head[cellHash(gr, cx, cy)]!; j >= 0; j = next[j]!) {
        if ((o === 0 && j >= i) || gx[j] !== cx || gy[j] !== cy) continue;
        const movJ = !fixed[j] && j !== drag;
        if (!movI && !movJ) continue;
        const dx = x[i]! - x[j]!;
        const dy = y[i]! - y[j]!;
        const d = Math.sqrt(dx * dx + dy * dy);
        const over = ri + r[j]! + CONTACT_GAP - d;
        if (over <= 0 || d < 1e-9) continue;
        const ux = dx / d;
        const uy = dy / d;
        const mj = mass[j]!;
        const tot = mi + mj;
        const app = (vx[i]! - vx[j]!) * ux + (vy[i]! - vy[j]!) * uy;
        if (app >= -BOUNCE_MIN || over > -app * dt * 1.1) continue;
        const imp = app * (1 + bounce);
        if (movI && movJ) {
          vx[i] = vx[i]! - ((imp * mj) / tot) * ux;
          vy[i] = vy[i]! - ((imp * mj) / tot) * uy;
          vx[j] = vx[j]! + ((imp * mi) / tot) * ux;
          vy[j] = vy[j]! + ((imp * mi) / tot) * uy;
        } else if (movI) {
          vx[i] = vx[i]! - imp * ux;
          vy[i] = vy[i]! - imp * uy;
        } else {
          vx[j] = vx[j]! + imp * ux;
          vy[j] = vy[j]! + imp * uy;
        }
        if (-app > 600 && -app > w.hit) {
          w.hit = -app;
          w.hx = (x[i]! + x[j]!) / 2;
          w.hy = (y[i]! + y[j]!) / 2;
        }
      }
    }
  }
}
