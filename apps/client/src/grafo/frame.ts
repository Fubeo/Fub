// Passo di un fotogramma del grafo, misura di fase, spinta e salto (portati da `PLAN-ui/graph.js` righe 338–409, T10).
// Nessuna dipendenza dal DOM: prende lo stato e l'ora come argomenti.
import { fitOf, graphBounds } from "./camera";
import { hlSync, matchSet } from "./paint/scene";
import {
  G_DT,
  WOB,
  alive,
  worldCanRest,
  worldLand,
  worldStep,
  worldWake,
  type PhysicsConfig,
} from "./sim";

const SLEEP_WIN = 20;
import type { GraphState, PhaseKind } from "./state";

export interface FrameBudget {
  /// Tetto di passi per fotogramma (di serie: 1 sopra 3000 nodi, altrimenti 3).
  max: number;
  /// Orologio ad alta risoluzione per misurare il costo del passo (`performance.now` di serie).
  clock?: () => number;
}

export interface FrameResult {
  draw: boolean;
  again: boolean;
  phaseChanged: boolean;
}

/// A moto ridotto un preset agitato diventa calmo: l'agitazione è moto infinito.
export function calm(P: PhysicsConfig): PhysicsConfig {
  return alive(P) ? { ...P, temperature: 0, swirl: 0 } : P;
}

/// Misura il comportamento del grafo agitato (solido / liquido / gas).
/// Rende `true` se `s.phase` è cambiata.
export function measurePhase(s: GraphState, dt: number): boolean {
  const w = s.w;
  const n = w.n;
  if (!(s.conf.physics.temperature > 0) || n < 6 || n > 4000 || s.mode !== "modifica") {
    if (s.phase) {
      s.phase = "";
      s.ema = null;
      return true;
    }
    return false;
  }
  let E = s.ema;
  if (!E || E.n !== n) {
    E = s.ema = { n, x: Float32Array.from(w.x), y: Float32Array.from(w.y), d: 0, t: 0 };
  }
  const beta = Math.min(1, dt / 1.2);
  const ex = E.x;
  const ey = E.y;
  let cx = 0;
  let cy = 0;
  let ax = 0;
  let ay = 0;
  let u = 0;
  let qx = 0;
  let qy = 0;
  for (let i = 0; i < n; i++) {
    ex[i] = ex[i]! + (w.x[i]! - ex[i]!) * beta;
    ey[i] = ey[i]! + (w.y[i]! - ey[i]!) * beta;
    cx += w.x[i]!;
    cy += w.y[i]!;
    ax += ex[i]!;
    ay += ey[i]!;
  }
  cx /= n;
  cy /= n;
  ax /= n;
  ay /= n;
  for (let i = 0; i < n; i++) {
    const dx = w.x[i]! - cx;
    const dy = w.y[i]! - cy;
    const ux = dx - ex[i]! + ax;
    const uy = dy - ey[i]! + ay;
    u += ux * ux + uy * uy;
    qx += dx * dx;
    qy += dy * dy;
  }
  const step = Math.sqrt((4.8 * 4.8 * Math.sqrt(qx / n) * Math.sqrt(qy / n)) / n) || 1;
  E.d += (Math.sqrt(u / n) / step - E.d) * Math.min(1, dt / 0.8);
  E.t += dt;
  if (E.t < 1.6) return false;
  const p: PhaseKind =
    E.d < (s.phase === "solido" ? 0.18 : 0.15)
      ? "solido"
      : E.d < (s.phase === "gas" ? 0.5 : 0.6)
        ? "liquido"
        : "gas";
  if (p !== s.phase) {
    s.phase = p;
    return true;
  }
  return false;
}

/// Avanza la fisica e le animazioni di un fotogramma (senza DOM).
export function stepFrame(s: GraphState, now: number, budget: FrameBudget): FrameResult {
  const real = s.last ? (now - s.last) / 1000 : G_DT;
  const dt = Math.min(0.05, Math.max(0, real));
  s.last = now;
  let more = false;
  let phaseChanged = false;
  const w = s.w;
  const P = s.conf.physics;
  const gfx = s.conf.graphics;
  const rm = s.reduced;
  const n = w.n;
  const clock = budget.clock ?? (() => performance.now());

  s.fps += (1 / Math.max(real, 1e-3) - s.fps) * 0.08;

  if (!rm && !s.asleep && !s.paused && n) {
    s.acc += dt * s.speed;
    let steps = 0;
    const max = n > 3000 ? Math.min(1, budget.max) : Math.min(3, budget.max);
    const t0 = clock();
    while (s.acc >= G_DT && steps < max) {
      if (w.land > 0 || worldCanRest(w, P)) {
        if (worldLand(w)) {
          s.asleep = true;
          break;
        }
      } else {
        worldStep(w, P);
      }
      s.acc -= G_DT;
      steps++;
    }
    if (steps === max) s.acc = 0;
    if (steps) {
      const ms = (clock() - t0) / steps;
      s.ms += (ms - s.ms) * 0.12;
      if (s.ms * Math.min(max, Math.max(1, s.speed)) > 7.5 && w.eco < 3) {
        if (++s.slow > 20) {
          w.eco++;
          s.slow = 0;
          s.ms *= 0.7;
        }
      } else if (s.ms < 2.2 && w.eco > 0) {
        if (--s.slow < -90) {
          w.eco--;
          s.slow = 0;
        }
      } else {
        s.slow = 0;
      }
      if (w.hit > 0) {
        if (s.ripples.length < 4 && n <= 2000) {
          s.ripples.push({ x: w.hx, y: w.hy, age: 0, r: 0, range: Math.min(110, w.hit * 0.07) });
        }
        w.hit = 0;
      }
      if (measurePhase(s, steps * G_DT)) phaseChanged = true;
    }
    s.hot = !s.asleep;
    if (s.asleep) s.labels.labDirty = true;
    more = true;
  } else if (s.hot && !s.paused) {
    s.hot = false;
    s.labels.labDirty = true;
    more = true;
  }

  // Il polso: energia campionata per la plancia.
  s.pulse[s.pulseAt++ % s.pulse.length] =
    s.asleep || !n ? 0 : Math.min(1, Math.log1p(Math.sqrt(2 * w.energy)) / Math.log1p(900));

  // Ondulazione (gelatina) fino a 700 nodi.
  if (!rm && gfx.wobble > 0 && n <= 700) {
    const ws = s.ws;
    const wv = s.wv;
    const wa = s.wa;
    const sc = s.cam.k;
    for (let i = 0; i < n; i++) {
      const sp = Math.hypot(w.vx[i]!, w.vy[i]!) * sc;
      if (ws[i] === 0 && wv[i] === 0 && sp < 20) continue;
      const target = gfx.wobble * WOB.cap * (sp / (sp + WOB.speed / 3));
      wv[i] = wv[i]! + (-WOB.omega * WOB.omega * (ws[i]! - target) - 2 * WOB.zeta * WOB.omega * wv[i]!) * dt;
      ws[i] = ws[i]! + wv[i]! * dt;
      if (sp > 20) wa[i] = Math.atan2(w.vy[i]!, w.vx[i]!);
      if (Math.abs(ws[i]!) > 0.004 || Math.abs(wv[i]!) > 0.03) more = true;
      else {
        ws[i] = 0;
        wv[i] = 0;
      }
    }
  }

  if (s.ripples.length) {
    for (const r of s.ripples) r.age += dt / 0.75;
    s.ripples = s.ripples.filter((r) => r.age < 1);
    more = true;
  }
  if (s.toolAt && s.toolAt.down) more = true;

  // Inseguimento della camera mentre il grafo si distende.
  if (s.follow && s.hot && !s.to && n && !s.down && s.W > 0 && s.H > 0) {
    const t = fitOf(graphBounds(s, s.path), s.W, s.H);
    const c = s.cam;
    const q = alive(P) ? 0.03 : 0.06;
    c.x += (t.x - c.x) * q;
    c.y += (t.y - c.y) * q;
    c.k += (t.k - c.k) * q;
  }

  // Volo della camera verso `to`.
  if (s.to) {
    const c = s.cam;
    const t = s.to;
    c.x += (t.x - c.x) * 0.2;
    c.y += (t.y - c.y) * 0.2;
    c.k += (t.k - c.k) * 0.2;
    if (
      Math.abs(t.x - c.x) + Math.abs(t.y - c.y) < 0.3 / c.k &&
      Math.abs(t.k - c.k) < 0.002 * c.k
    ) {
      s.cam = { ...t };
      s.to = null;
      s.labels.labDirty = true;
    }
    more = true;
  }

  // Accensione del nodo sotto il puntatore o col fuoco.
  if (s.hl.length) {
    for (const h of s.hl) {
      if (rm) h.v = h.to;
      else {
        h.v += (h.to - h.v) * (h.to ? 0.22 : 0.13);
        if (Math.abs(h.to - h.v) < 0.012) h.v = h.to;
        else more = true;
      }
    }
    s.hl = s.hl.filter((h) => h.to || h.v > 0);
  }

  // Attenuazione del filtro / legenda.
  if (Math.abs(s.litTo - s.lit) > 0.01) {
    s.lit += (s.litTo - s.lit) * (rm ? 1 : 0.28);
    more = true;
  } else {
    s.lit = s.litTo;
  }

  // Entrata dei nodi nuovi.
  for (let i = 0; i < n; i++) {
    if (s.a[i]! < 1) {
      s.a[i] = Math.min(1, s.a[i]! + (rm ? 1 : 0.09));
      more = true;
    }
  }

  return { draw: s.W > 0 && s.H > 0, again: more, phaseChanged };
}

/// A moto ridotto porta il grafo a riposo in un colpo (o a pezzi da `budgetMs`).
/// Rende `true` se ha finito, `false` se serve una continuazione tra 24 ms.
export function jump(
  s: GraphState,
  alpha: number,
  options: { clock?: () => number } = {},
): boolean {
  const w = s.w;
  const P = calm(s.conf.physics);
  const held = w.drag >= 0 || (w.tool !== null && w.tool.k > 0);
  const max = held ? 90 : 420;
  const budgetMs = held ? 12 : 45;
  const clock = options.clock ?? (() => performance.now());
  const t0 = clock();
  let done = held;
  worldWake(w, alpha);
  for (let i = 0; i < max; i++) {
    if (i > SLEEP_WIN && worldCanRest(w, P)) {
      done = true;
      break;
    }
    worldStep(w, P);
    if ((i & 7) === 7 && clock() - t0 > budgetMs) break;
  }
  if (!done && w.alpha > 1e-7) return false;
  w.vx.fill(0);
  w.vy.fill(0);
  w.osc.fill(0);
  w.hit = 0;
  w.alpha = held ? w.alpha : 0;
  s.asleep = true;
  s.hot = false;
  s.labels.labDirty = true;
  if (s.follow && !held && s.W > 0 && s.H > 0) {
    s.cam = fitOf(graphBounds(s, s.path), s.W, s.H);
    s.to = null;
  }
  return true;
}

/// Risveglia il grafo (`alpha = 0` solo per ridisegnare).
/// Rende `"jump"` se con moto ridotto serve `jump(s, alpha)`, altrimenti `"frame"`.
export function kick(s: GraphState, alpha: number): "jump" | "frame" {
  const rm = s.reduced;
  let mode: "jump" | "frame" = "frame";
  if (alpha && rm) {
    mode = "jump";
  } else if (alpha) {
    worldWake(s.w, alpha);
    s.asleep = false;
  } else if (alive(s.conf.physics) && !rm) {
    s.asleep = false;
  }
  hlSync(s);
  s.litTo = matchSet(s, s.path) ? 1 : 0;
  s.labels.labDirty = true;
  return mode;
}
