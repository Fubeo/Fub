// Planata fluida e geometria degli archi orientati per il grafo locale (`PLAN.md` Piano 5 T16).
// Porting tipato di `lgvAnim`, `lgvEdgeD` e `lgvPaint` (`PLAN-ui/vicini.js` 232–272).

import { reducedMotion } from "../../theme/reduced-motion";

export interface LocalNodeLabel {
  readonly on: boolean;
  readonly side?: "l" | "r" | "t" | "b";
  readonly anchor?: "start" | "middle" | "end";
  readonly lines?: readonly string[];
  readonly dx?: number;
  readonly dy?: number;
}

export interface LocalNodeSprite {
  readonly id: string;
  d: number;
  x: number;
  y: number;
  o: number;
  r: number;
  tx: number;
  ty: number;
  to: number;
  tr: number;
  fx: number;
  fy: number;
  fo: number;
  fr: number;
  lab: LocalNodeLabel;
  next?: LocalNodeLabel;
  tmpLab?: LocalNodeLabel | null;
  readonly g: SVGGElement;
  readonly c: SVGCircleElement;
  readonly h: SVGCircleElement;
  readonly t: SVGTextElement;
}

export interface LocalEdgeSprite {
  readonly a: string;
  readonly b: string;
  fw: boolean;
  bw: boolean;
  o: number;
  to: number;
  fo: number;
  readonly el: SVGPathElement;
}

export interface LocalAnimState {
  readonly nodes: Map<string, LocalNodeSprite>;
  readonly edges: Map<string, LocalEdgeSprite>;
  readonly applyLabel: (node: LocalNodeSprite, label: LocalNodeLabel) => void;
  readonly onEnd?: () => void;
}

export interface LocalAnimHandle {
  cancel(): void;
}

const EXIT_MS = 160;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const fmt = (n: number): string => n.toFixed(1);

/// Tracciato SVG dell'arco orientato dal bordo di `A` al bordo di `B`, con
/// eventuali punte nei versi `fw` (A → B) e `bw` (B → A).
export function lgvEdgeD(
  a: { readonly x: number; readonly y: number; readonly r: number },
  b: { readonly x: number; readonly y: number; readonly r: number },
  fw: boolean,
  bw: boolean,
): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = Math.hypot(dx, dy);
  if (L < a.r + b.r + 6) return "";

  const ux = dx / L;
  const uy = dy / L;
  const x0 = a.x + ux * (a.r + 2);
  const y0 = a.y + uy * (a.r + 2);
  const x1 = b.x - ux * (b.r + 2);
  const y1 = b.y - uy * (b.r + 2);

  const head = (x: number, y: number, vx: number, vy: number): string =>
    `M${fmt(x - vx * 4.5 - vy * 2.7)} ${fmt(y - vy * 4.5 + vx * 2.7)}` +
    `L${fmt(x)} ${fmt(y)}` +
    `L${fmt(x - vx * 4.5 + vy * 2.7)} ${fmt(y - vy * 4.5 - vx * 2.7)}`;

  let d = `M${fmt(x0)} ${fmt(y0)}L${fmt(x1)} ${fmt(y1)}`;
  if (L > a.r + b.r + 16) {
    if (fw) d += head(x1, y1, ux, uy);
    if (bw) d += head(x0, y0, -ux, -uy);
  }
  return d;
}

/// Applica le posizioni e le opacità correnti agli elementi SVG di nodi e archi.
export function lgvPaint(
  nodes: ReadonlyMap<string, LocalNodeSprite>,
  edges: ReadonlyMap<string, LocalEdgeSprite>,
): void {
  for (const s of nodes.values()) {
    s.g.setAttribute("transform", `translate(${fmt(s.x)} ${fmt(s.y)})`);
    s.g.style.setProperty("opacity", s.o.toFixed(3));
    s.c.setAttribute("r", fmt(s.r));
    s.h.setAttribute("r", fmt(s.r + 4));
    const lab = s.tmpLab ?? s.lab;
    if (lab.on && lab.dx !== undefined && lab.dy !== undefined) {
      s.t.setAttribute("transform", `translate(${fmt(s.x + lab.dx)} ${fmt(s.y + lab.dy)})`);
    }
  }
  for (const e of edges.values()) {
    const a = nodes.get(e.a);
    const b = nodes.get(e.b);
    e.el.setAttribute("d", a && b ? lgvEdgeD(a, b, e.fw, e.bw) : "");
    e.el.style.setProperty("opacity", a && b ? (e.o * Math.min(a.o, b.o)).toFixed(3) : "0");
  }
}

/// Anima la planata di nodi e archi (260 ms di serie, 160 ms per l'uscita, curva
/// cubica `1 - (1 - k)^3`). Con `reducedMotion()` o `dur <= 0` salta all'arrivo.
export function lgvAnim(state: LocalAnimState, dur = 260): LocalAnimHandle {
  let rafId = 0;
  let cancelled = false;

  for (const s of state.nodes.values()) {
    s.fx = s.x;
    s.fy = s.y;
    s.fo = s.o;
    s.fr = s.r;
    const next = s.next ?? { on: false };
    const keep = s.lab.on && next.on && s.lab.side === next.side;
    if (keep) {
      state.applyLabel(s, next);
    } else if (s.lab.on) {
      state.applyLabel(s, { ...s.lab, on: false });
    }
  }
  for (const e of state.edges.values()) {
    e.fo = e.o;
  }

  const finish = () => {
    for (const [id, s] of state.nodes) {
      if (s.to === 0) {
        s.g.remove();
        s.t.remove();
        state.nodes.delete(id);
      } else if (s.next && !(s.lab.on && s.next.on && s.lab.side === s.next.side)) {
        state.applyLabel(s, s.next);
      }
    }
    for (const [k, e] of state.edges) {
      if (e.to === 0) {
        e.el.remove();
        state.edges.delete(k);
      }
    }
    state.onEnd?.();
    lgvPaint(state.nodes, state.edges);
  };

  if (dur <= 0 || reducedMotion()) {
    for (const s of state.nodes.values()) {
      s.x = s.tx;
      s.y = s.ty;
      s.o = s.to;
      s.r = s.tr;
    }
    for (const e of state.edges.values()) {
      e.o = e.to;
    }
    finish();
    return { cancel() {} };
  }

  const t0 = performance.now();
  const step = (now: number) => {
    if (cancelled) return;
    const elapsed = now - t0;
    const k = clamp(elapsed / dur, 0, 1);
    const q = 1 - (1 - k) ** 3;
    const out = clamp(elapsed / EXIT_MS, 0, 1);

    for (const s of state.nodes.values()) {
      s.x = s.fx + (s.tx - s.fx) * q;
      s.y = s.fy + (s.ty - s.fy) * q;
      s.r = s.fr + (s.tr - s.fr) * q;
      s.o = s.to < s.fo ? s.fo * (1 - out) : s.fo + (s.to - s.fo) * q;
    }
    for (const e of state.edges.values()) {
      e.o = e.to < e.fo ? e.fo * (1 - out) : e.fo + (e.to - e.fo) * q;
    }

    if (k < 1) {
      lgvPaint(state.nodes, state.edges);
      rafId = requestAnimationFrame(step);
    } else {
      rafId = 0;
      finish();
    }
  };

  rafId = requestAnimationFrame(step);
  return {
    cancel() {
      cancelled = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
  };
}
