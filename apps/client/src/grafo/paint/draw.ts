// Disegno principale del grafo su canvas 2D (portato da `PLAN-ui/graph.js` righe 217–332, T8).
import { tickLabels, type MeasureTextFn } from "../labels";
import { alive, clampN } from "../sim";
import { TOOL_R, TOOL_TONE } from "../tools-spec";
import { arrowHead, EG, edgeGeom, HEAD_L, HEAD_N } from "./edges";
import { centre, drawR, matchSet, nearSync, nodeColor, otherEnd } from "./scene";
import { sprite } from "./sprites";
import { NODE_STYLES, nodeStyleOf, rgba, TAU } from "./styles";
import type { DrawScene, PathLayer } from "./types";

const o01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function seedHash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function drawGraph(
  scene: DrawScene,
  main: CanvasRenderingContext2D,
  grid: CanvasRenderingContext2D,
  now: number,
  path: PathLayer | null,
  measure: MeasureTextFn,
): boolean {
  if (!scene.W || !scene.H) return false;
  const c = main;
  const b = grid;
  const k = scene.cam.k;
  const C = scene.C;
  const dpr = scene.dpr;
  const gfx = scene.conf.graphics;
  const w = scene.w;
  const n = w.n;
  const W = scene.W;
  const H = scene.H;
  const meta = scene.meta;
  const sx = scene.sx;
  const sy = scene.sy;
  const rr = scene.rr;
  const match = matchSet(scene, path);
  const dim = 1 - 0.72 * scene.lit;
  const key = scene.try || scene.conf.nodeStyle;
  const st = nodeStyleOf(key);
  const rm = scene.reduced;
  const cen = centre(scene);
  const seedId = scene.seed >= 0 && scene.seed < n ? meta[scene.seed]!.id : null;
  const many = n > 700;
  const dots = n > 4000 && k < 0.5;
  const near = scene.near;
  let more = false;

  b.setTransform(dpr, 0, 0, dpr, 0, 0);
  b.clearRect(0, 0, W, H);
  if (gfx.grid && k > 0.12) {
    const step = 26 * k * (k < 0.6 ? 2 : 1) * (k < 0.3 ? 2 : 1);
    const gx = (((W / 2 - scene.cam.x * k) % step) + step) % step;
    const gy = (((H / 2 - scene.cam.y * k) % step) + step) % step;
    b.fillStyle = C.line;
    b.globalAlpha = 0.36;
    for (let x = gx; x < W; x += step) {
      for (let y = gy; y < H; y += step) {
        b.fillRect(Math.round(x), Math.round(y), 1, 1);
      }
    }
    b.globalAlpha = 1;
  }

  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (gfx.trail && scene.hot && !scene.panned && !scene.to && !rm) {
    c.globalCompositeOperation = "destination-out";
    c.globalAlpha = 0.22;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
  } else {
    c.clearRect(0, 0, W, H);
  }
  scene.panned = false;
  c.lineCap = "round";
  c.lineJoin = "round";

  const ox = W / 2 - scene.cam.x * k;
  const oy = H / 2 - scene.cam.y * k;
  for (let i = 0; i < n; i++) {
    sx[i] = w.x[i]! * k + ox;
    sy[i] = w.y[i]! * k + oy;
    rr[i] = drawR(scene, i, st);
  }
  nearSync(scene);
  for (const h of scene.hl) {
    if (h.i < n) rr[h.i] = rr[h.i]! * (1 + 0.14 * h.v);
  }

  const on = (i: number) => !match || match.has(i);
  const ew = gfx.edgeWidth * clampN(Math.sqrt(k), 0.72, 1.25);
  const lk = clampN(Math.sqrt(scene.conf.physics.springStiffness / 0.02), 0.3, 1);
  const ea = gfx.edgeOpacity * lk;
  const hs = clampN(k, 0.85, 1.2) * Math.sqrt(gfx.edgeWidth);
  const sway = rm ? 0 : gfx.wobble * 0.012 * k;
  const heads = gfx.arrows === "always" && k > 0.3 && !many;
  const batch = w.m > 700 || dots;

  if (batch) {
    c.strokeStyle = C.edge;
    c.lineWidth = Math.max(0.5, ew * 0.9 * Math.min(1, k * 1.6));
    c.globalAlpha = ea * 0.8 * (match ? dim : 1) * (w.m > 6000 ? 0.5 : 1);
    c.beginPath();
    for (let e = 0; e < w.m; e++) {
      const a = w.ea[e]!;
      const d = w.eb[e]!;
      const x1 = sx[a]!;
      const y1 = sy[a]!;
      const x2 = sx[d]!;
      const y2 = sy[d]!;
      if ((x1 < 0 && x2 < 0) || (x1 > W && x2 > W) || (y1 < 0 && y2 < 0) || (y1 > H && y2 > H)) continue;
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
    }
    c.stroke();
  } else {
    for (let e = 0; e < w.m; e++) {
      const a = w.ea[e]!;
      const d = w.eb[e]!;
      const soft = w.soft[e] !== 0;
      const head = heads && !soft;
      const len = edgeGeom(scene, e, gfx.edgeCurvature, sway, head ? 3 + (HEAD_L - HEAD_N) * hs : 2.5);
      if (!len) continue;
      c.globalAlpha = ea * Math.min(scene.a[a]!, scene.a[d]!) * (match && !(on(a) && on(d)) ? dim * 0.7 : 1);
      c.strokeStyle = C.edge;
      c.lineWidth = ew * (soft ? 0.9 : 1);
      if (soft) c.setLineDash([1.5, 4.5]);
      c.beginPath();
      c.moveTo(EG[0]!, EG[1]!);
      c.quadraticCurveTo(EG[2]!, EG[3]!, EG[4]!, EG[5]!);
      c.stroke();
      if (soft) c.setLineDash([]);
      if (head && len > 32) {
        c.fillStyle = C.edge;
        arrowHead(c, EG[4]! + EG[6]! * (HEAD_L - HEAD_N) * hs, EG[5]! + EG[7]! * (HEAD_L - HEAD_N) * hs, EG[6]!, EG[7]!, hs);
      }
    }
  }

  const tips = gfx.arrows !== "never";
  for (const h of scene.hl) {
    if (h.v < 0.02 || h.i >= n) continue;
    const i = h.i;
    const t = 1 - (1 - h.v) ** 3;
    const start = scene.adjO[i] ?? 0;
    const end = scene.adjO[i + 1] ?? start;
    for (let q = start; q < end; q++) {
      const e = scene.adjE[q]!;
      const soft = w.soft[e] !== 0;
      const out = w.ea[e] === i;
      const hd = tips && !soft && !dots;
      const len = edgeGeom(scene, e, batch ? 0 : gfx.edgeCurvature, batch ? 0 : sway, hd ? 3 + (HEAD_L - HEAD_N) * hs * 1.1 : 2.5);
      if (!len) continue;
      let x0 = EG[0]!;
      let y0 = EG[1]!;
      let cx = EG[2]!;
      let cy = EG[3]!;
      let x1 = EG[4]!;
      let y1 = EG[5]!;
      const ex = x1;
      const ey = y1;
      const tx = EG[6]!;
      const ty = EG[7]!;
      if (t < 0.999) {
        if (out) {
          const qx = x0 + (cx - x0) * t;
          const qy = y0 + (cy - y0) * t;
          const rx = cx + (x1 - cx) * t;
          const ry = cy + (y1 - cy) * t;
          x1 = qx + (rx - qx) * t;
          y1 = qy + (ry - qy) * t;
          cx = qx;
          cy = qy;
        } else {
          const u = 1 - t;
          const qx = x0 + (cx - x0) * u;
          const qy = y0 + (cy - y0) * u;
          const rx = cx + (x1 - cx) * u;
          const ry = cy + (y1 - cy) * u;
          x0 = qx + (rx - qx) * u;
          y0 = qy + (ry - qy) * u;
          cx = rx;
          cy = ry;
        }
      }
      const al = Math.min(scene.a[w.ea[e]!]!, scene.a[w.eb[e]!]!) * (match && !(on(w.ea[e]!) && on(w.eb[e]!)) ? dim : 1);
      c.strokeStyle = C.accent;
      if (soft) c.setLineDash([1.5, 4.5]);
      c.globalAlpha = 0.16 * h.v * al;
      c.lineWidth = ew * 1.6 + 4;
      c.beginPath();
      c.moveTo(x0, y0);
      c.quadraticCurveTo(cx, cy, x1, y1);
      c.stroke();
      c.globalAlpha = h.v * al;
      c.lineWidth = ew * 1.6;
      c.beginPath();
      c.moveTo(x0, y0);
      c.quadraticCurveTo(cx, cy, x1, y1);
      c.stroke();
      if (soft) c.setLineDash([]);
      if (hd && len > 40) {
        c.globalAlpha = al * (out ? o01((h.v - 0.55) / 0.45) : h.v);
        c.fillStyle = C.accent;
        arrowHead(c, ex + tx * (HEAD_L - HEAD_N) * hs * 1.1, ey + ty * (HEAD_L - HEAD_N) * hs * 1.1, tx, ty, hs * 1.1);
      }
    }
  }

  c.globalAlpha = 1;
  if (path && path.draw(c, C, ew, hs, batch, sway, gfx, now, rm)) more = true;

  for (const r of scene.ripples) {
    const range = r.range ?? r.r;
    const R = (1 - (1 - r.age) ** 3) * range * k;
    const f = 1 - r.age;
    if (R < 0.5) continue;
    c.globalAlpha = 0.55 * f * f;
    c.strokeStyle = C.accent;
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(r.x * k + ox, r.y * k + oy, R, 0, TAU);
    c.stroke();
  }

  const T = scene.toolAt;
  if (T && scene.mode === "modifica" && scene.tool !== "hand" && scene.tool !== "wave") {
    const br = rm ? 0.5 : 0.5 + 0.5 * Math.sin((now / 1000) * TAU * 0.8);
    const R = TOOL_R * (T.down ? 0.96 + 0.04 * br : 1);
    const tone = TOOL_TONE[scene.tool];
    c.strokeStyle = tone === "cold" ? C.g[1]! : tone === "hot" ? C.g[2]! : C.accent;
    c.globalAlpha = T.down ? 0.5 + 0.2 * br : 0.28;
    c.lineWidth = T.down ? 2 : 1.5;
    c.setLineDash(T.down ? [] : [3, 5]);
    c.beginPath();
    c.arc(T.x, T.y, R, 0, TAU);
    c.stroke();
    c.setLineDash([]);
  }
  c.globalAlpha = 1;

  const openRing = st === NODE_STYLES.cerchi || st === NODE_STYLES.sfumato;
  if (dots) {
    const by = new Map<string, number[]>();
    for (let i = 0; i < n; i++) {
      const x = sx[i]!;
      const y = sy[i]!;
      if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;
      const col = nodeColor(scene, meta[i]!, seedId);
      let l = by.get(col);
      if (!l) {
        l = [];
        by.set(col, l);
      }
      l.push(i);
    }
    for (const [col, l] of by) {
      c.fillStyle = col;
      for (const i of l) {
        c.globalAlpha = on(i) ? 1 : dim;
        const s = Math.max(1.6, w.r[i]! * k * 1.3);
        c.fillRect(sx[i]! - s / 2, sy[i]! - s / 2, s, s);
      }
    }
    c.globalAlpha = 1;
    for (const [i, v] of near) {
      c.fillStyle = C.accent;
      const s = Math.max(3, w.r[i]! * k * 1.6) * (0.6 + 0.4 * v);
      c.fillRect(sx[i]! - s / 2, sy[i]! - s / 2, s, s);
    }
  } else {
    for (let i = 0; i < n; i++) {
      const al = scene.a[i]!;
      if (al < 0.02) continue;
      const x = sx[i]!;
      const y = sy[i]!;
      if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue;
      const m = meta[i]!;
      const r = rr[i]!;
      const open = m.kind === "note" && !m.fake && scene.open.has(i);
      const sd = seedId !== null && m.id === seedId;
      const ga = al * (on(i) ? 1 : dim);
      const col = nodeColor(scene, m, seedId);
      const lv = near.get(i) || 0;
      if (lv > 0.02) {
        if (i === cen || scene.hl.some((h) => h.i === i)) {
          const R = r * 2.3 + 9;
          const g = c.createRadialGradient(x, y, r * 0.7, x, y, R);
          g.addColorStop(0, rgba(col, (C.dark ? 0.42 : 0.3) * lv));
          g.addColorStop(1, rgba(col, 0));
          c.globalAlpha = ga;
          c.fillStyle = g;
          c.beginPath();
          c.arc(x, y, R, 0, TAU);
          c.fill();
        } else {
          c.globalAlpha = ga * (C.dark ? 0.26 : 0.17) * lv;
          c.fillStyle = C.accent;
          c.beginPath();
          c.arc(x, y, r + 5.5, 0, TAU);
          c.fill();
        }
      }
      c.globalAlpha = ga;
      if (sd) {
        c.beginPath();
        st.shape(c, m, x, y, r + 5);
        c.lineWidth = 1.5;
        c.strokeStyle = C.accent;
        c.globalAlpha = ga * 0.4;
        c.stroke();
        c.globalAlpha = ga;
      }
      const S_ = {
        col,
        C,
        k,
        seed: sd,
        open,
        pulse: open && gfx.pulse && scene.hot && !rm && !many ? (((now / 1000) * 0.9 + (seedHash(m.id) % 100) / 100) % 1) : null,
      };
      const s = scene.ws[i]!;
      if (many) {
        const R = Math.max(2, Math.round(r * 2) / 2);
        const sp = sprite(scene, key, st, col, R, m, S_);
        if (sp) c.drawImage(sp.cv, x - sp.pad, y - sp.pad, sp.size, sp.size);
      } else if (s > 0.012) {
        c.save();
        c.translate(x, y);
        c.rotate(scene.wa[i]!);
        c.scale(1 + s, 1 / (1 + s));
        c.rotate(-scene.wa[i]!);
        st.paint(c, m, 0, 0, r, S_);
        c.restore();
      } else {
        st.paint(c, m, x, y, r, S_);
      }
      c.globalAlpha = ga;
      if (open && !sd && openRing && !many) {
        c.lineWidth = 1.5;
        c.strokeStyle = C.accent;
        c.beginPath();
        c.arc(x, y, r * (st === NODE_STYLES.sfumato ? 0.86 : 1) + 2.5, 0, TAU);
        c.stroke();
      }
      if (i === scene.sel) {
        c.beginPath();
        st.shape(c, m, x, y, r + 4.5);
        c.lineWidth = 2;
        c.strokeStyle = C.accent;
        c.stroke();
      }
      if (i === scene.focus) {
        c.beginPath();
        st.shape(c, m, x, y, r + 7);
        c.lineWidth = 2;
        c.strokeStyle = C.accent;
        c.setLineDash([1, 4]);
        c.stroke();
        c.setLineDash([]);
      }
      if (w.fixed[i]) {
        const px = x + r * 0.74;
        const py = y - r * 0.74;
        c.beginPath();
        c.arc(px, py, 3.4, 0, TAU);
        c.fillStyle = C.sheet;
        c.fill();
        c.beginPath();
        c.arc(px, py, 2.2, 0, TAU);
        c.fillStyle = C.text;
        c.fill();
      }
    }
  }

  for (const h of scene.hl) {
    if (h.v < 0.02 || h.i >= n || dots || h.i === scene.sel) continue;
    const i = h.i;
    c.globalAlpha = h.v * scene.a[i]!;
    c.beginPath();
    st.shape(c, meta[i]!, sx[i]!, sy[i]!, rr[i]! + 3.5);
    c.lineWidth = 1.75;
    c.strokeStyle = C.accent;
    c.stroke();
  }
  c.globalAlpha = 1;
  if (path && !dots) path.rings(c, st);

  if (!dots) {
    const gp = path?.ix() ?? null;
    const tick = tickLabels(
      scene.labels,
      now,
      {
        n,
        sx,
        sy,
        rr,
        a: scene.a,
        meta: meta.map((m, i) => ({
          title: m.t,
          deg: m.deg,
          kind: m.kind,
          id: m.id,
          open: scene.open.has(i),
        })),
        neighborsOf: (i) => {
          const out: number[] = [];
          const start = scene.adjO[i] ?? 0;
          const end = scene.adjO[i + 1] ?? start;
          for (let q = start; q < end; q++) out.push(otherEnd(scene, scene.adjE[q]!, i));
          return out;
        },
        match,
        cen,
        seed: seedId,
        pathSet: gp?.set ?? null,
        pathEnds: gp?.end ?? null,
        k,
        camX: scene.cam.x,
        camY: scene.cam.y,
        hot: scene.hot,
        paused: scene.paused,
        busy: alive(scene.conf.physics) && scene.conf.physics.temperature > 60 && !rm,
        labelDensity: gfx.labelDensity,
        labelSize: gfx.labelSize,
        sfumato: st === NODE_STYLES.sfumato,
        W,
        H,
        fontFamily: C.font,
      },
      measure,
      rm,
    );
    if (tick.more) more = true;

    const tc = gfx.trail && !rm ? b : c;
    tc.textBaseline = "middle";
    tc.textAlign = "center";
    tc.lineJoin = "round";
    tc.lineWidth = 3.5;
    tc.strokeStyle = C.sheet;
    for (const [i, v] of scene.labels.lab) {
      if (i >= n) continue;
      const r = (st === NODE_STYLES.sfumato ? rr[i]! * 0.9 : rr[i]!) + 3;
      const th = v.px + 3;
      const hw = v.tw / 2;
      const m = meta[i]!;
      const lv = near.get(i) || 0;
      const oxS = (s: number) => (s === 2 ? r + 4 + hw : s === 3 ? -r - 4 - hw : 0);
      const oyS = (s: number) => (s === 0 ? r + th / 2 : s === 1 ? -r - th / 2 : 0);
      const e = v.sb * v.sb * (3 - 2 * v.sb);
      const x = sx[i]! + oxS(v.ps) + (oxS(v.side) - oxS(v.ps)) * e;
      const y = sy[i]! + oyS(v.ps) + (oyS(v.side) - oyS(v.ps)) * e;
      const al = v.a * scene.a[i]! * (on(i) ? 1 : dim);
      if (al < 0.02) continue;
      tc.font = `${v.tier === 2 ? 600 : v.tier === 1 ? 500 : 400} ${v.px}px ${C.font}`;
      tc.globalAlpha = al * (v.tier === 2 ? 1 : v.tier === 1 ? 0.92 : 0.8 + 0.2 * lv);
      tc.strokeText(m.t, x, y);
      tc.fillStyle = v.tier === 2 || lv > 0.3 ? C.text : C.muted;
      tc.fillText(m.t, x, y);
    }
    tc.globalAlpha = 1;
  }

  return more;
}
