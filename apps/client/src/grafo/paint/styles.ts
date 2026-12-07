// Stili dei nodi, colori del tema e campioni piccoli (portati da `PLAN-ui/graph-styles.js`, T8).
import { NODE_STYLE_IDS, type NodeStyleId } from "../looks";
import type { NodeMeta, NodeStyle, ThemeColors } from "./types";

export const TAU = Math.PI * 2;

/// I token da cui si prendono i colori dei gruppi, nell'ordine in cui si
/// assegnano (il gruppo più numeroso prende il primo). Copiati da `graph/render/atlas.ts`.
export const GROUP_TOKENS = [
  "--syn-keyword",
  "--syn-string",
  "--syn-function",
  "--syn-type",
  "--syn-literal",
  "--syn-operator",
  "--syn-heading",
  "--syn-name",
] as const;

export const diamond = (c: CanvasRenderingContext2D, x: number, y: number, r: number): void => {
  c.moveTo(x, y - r);
  c.lineTo(x + r, y);
  c.lineTo(x, y + r);
  c.lineTo(x - r, y);
  c.closePath();
};

export const kindPath = (
  c: CanvasRenderingContext2D,
  n: Pick<NodeMeta, "kind">,
  x: number,
  y: number,
  r: number,
): void => {
  if (n.kind === "tag") diamond(c, x, y, r);
  else if (n.kind === "file") c.roundRect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8, 2);
  else c.arc(x, y, r, 0, TAU);
};

const rgbaMemo = new Map<string, [number, number, number]>();
let probeCtx: CanvasRenderingContext2D | null = null;

function parseHexOrRgb(col: string): [number, number, number] | null {
  const s = col.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const h = hex[1]!;
    if (h.length === 3) {
      return [parseInt(h[0]! + h[0]!, 16), parseInt(h[1]! + h[1]!, 16), parseInt(h[2]! + h[2]!, 16)];
    }
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

export function rgba(col: string, a: number): string {
  let rgb = rgbaMemo.get(col);
  if (!rgb) {
    const parsed = parseHexOrRgb(col);
    if (parsed) {
      rgb = parsed;
      rgbaMemo.set(col, rgb);
    } else if (typeof document !== "undefined") {
      try {
        probeCtx = probeCtx || document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        if (probeCtx) {
          probeCtx.clearRect(0, 0, 1, 1);
          probeCtx.fillStyle = "#000";
          probeCtx.fillStyle = col;
          probeCtx.fillRect(0, 0, 1, 1);
          const d = probeCtx.getImageData(0, 0, 1, 1).data;
          rgb = [d[0]!, d[1]!, d[2]!];
          rgbaMemo.set(col, rgb);
        }
      } catch {
        return col;
      }
    }
  }
  if (!rgb) return col;
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
}

export function mixCol(c1: string, c2: string, t: number): string {
  const parse = (c: string) => {
    const out = rgba(c, 1);
    if (!out.startsWith("rgba(")) return null;
    return out.slice(5, -1).split(",").map(Number);
  };
  const a = parse(c1);
  const b = parse(c2);
  if (!a || !b) return c1;
  return `rgb(${a.slice(0, 3).map((v, i) => Math.round(v + (b[i]! - v) * t)).join(",")})`;
}

export function dashed(
  c: CanvasRenderingContext2D,
  n: Pick<NodeMeta, "kind">,
  x: number,
  y: number,
  r: number,
  C: ThemeColors,
): void {
  c.beginPath();
  kindPath(c, n, x, y, r);
  c.fillStyle = C.sheet;
  c.fill();
  c.setLineDash([2.5, 2.5]);
  c.lineWidth = 1.3;
  c.strokeStyle = C.muted;
  c.stroke();
  c.setLineDash([]);
}

export const NODE_STYLES: Record<NodeStyleId, NodeStyle> = {
  cerchi: {
    name: "Cerchi",
    desc: "Dischi pieni e netti, staccati dai fili da un anello di carta.",
    scale: 1,
    shape: (c, n, x, y, r) => kindPath(c, n, x, y, r),
    paint(c, n, x, y, r, st) {
      if (n.kind === "ghost") return dashed(c, n, x, y, r, st.C);
      c.beginPath();
      kindPath(c, n, x, y, r);
      c.lineWidth = 2;
      c.strokeStyle = st.C.sheet;
      c.stroke();
      c.fillStyle = st.col;
      c.fill();
      if (st.pulse !== null) {
        c.beginPath();
        c.arc(x, y, r + 4 + 3 * st.pulse, 0, TAU);
        c.lineWidth = 1.5;
        c.strokeStyle = rgba(st.col, 0.35 * (1 - st.pulse));
        c.stroke();
      }
    },
  },
  sfumato: {
    name: "Sfumato",
    desc: "Sfere morbide con il loro alone, come nel grafo di prima.",
    scale: 1.18,
    shape: (c, _n, x, y, r) => c.arc(x, y, r * 0.86, 0, TAU),
    paint(c, n, x, y, r, st) {
      const a = n.kind === "ghost" ? 0.4 : 1;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rgba(st.col, a));
      g.addColorStop(0.5, rgba(st.col, a));
      g.addColorStop(1, rgba(st.col, 0));
      const h = c.createRadialGradient(x, y, r * 0.7, x, y, r * 2);
      h.addColorStop(0, rgba(st.col, (st.C.dark ? 0.34 : 0.24) * a));
      h.addColorStop(1, rgba(st.col, 0));
      c.fillStyle = h;
      c.fillRect(x - r * 2, y - r * 2, r * 4, r * 4);
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
      if (st.pulse !== null) {
        const R = r * (2.1 + 0.5 * st.pulse);
        const p = c.createRadialGradient(x, y, r * 0.8, x, y, R);
        p.addColorStop(0, rgba(st.col, 0.3 * (1 - st.pulse)));
        p.addColorStop(1, rgba(st.col, 0));
        c.fillStyle = p;
        c.fillRect(x - R, y - R, R * 2, R * 2);
      }
    },
  },
  anelli: {
    name: "Anelli",
    desc: "Solo il tratto, come le figure di Fub: pieno chi è aperto.",
    scale: 1.08,
    shape: (c, n, x, y, r) => kindPath(c, n, x, y, r),
    paint(c, n, x, y, r, st) {
      if (n.kind === "ghost") return dashed(c, n, x, y, r, st.C);
      c.beginPath();
      kindPath(c, n, x, y, r);
      c.fillStyle = st.seed ? st.col : st.C.sheet;
      c.fill();
      c.lineWidth = 1.6;
      c.strokeStyle = st.col;
      c.stroke();
      if (st.open && !st.seed) {
        c.beginPath();
        c.arc(x, y, Math.max(1.6, r * 0.4), 0, TAU);
        c.fillStyle = st.col;
        c.fill();
      }
      if (st.pulse !== null) {
        c.beginPath();
        c.arc(x, y, r + 3 + 4 * st.pulse, 0, TAU);
        c.lineWidth = 1.2;
        c.strokeStyle = rgba(st.col, 0.4 * (1 - st.pulse));
        c.stroke();
      }
    },
  },
};

export const STYLE_KEYS = NODE_STYLE_IDS;

export const nodeStyleOf = (id: NodeStyleId): NodeStyle => NODE_STYLES[id] ?? NODE_STYLES.cerchi;

export function themeColors(el: Element = document.documentElement): ThemeColors {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  const accent = v("--accent");
  const line = v("--border-strong");
  const muted = v("--muted");
  const chip = v("--chip") || v("--bg-elev");
  const font = v("--font-ui") || "system-ui, sans-serif";
  const g = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => v(`--g${i}`) || v(GROUP_TOKENS[i - 1]!) || accent);
  return {
    text: v("--text"),
    muted,
    line,
    edge: mixCol(line, muted, 0.38),
    soft: v("--border"),
    accent,
    wash: v("--accent-wash"),
    sheet: v("--sheet"),
    chip,
    node: v("--graph-node"),
    g,
    dark: cs.colorScheme.includes("dark"),
    font,
  };
}

export function colorKey(C: ThemeColors): string {
  return [
    C.text,
    C.muted,
    C.line,
    C.edge,
    C.soft,
    C.accent,
    C.wash,
    C.sheet,
    C.chip,
    C.node,
    ...C.g,
    C.dark ? "1" : "0",
    C.font,
  ].join("|");
}

type MiniNode = readonly [number, number, number, NodeMeta["kind"], string, number];

export const MINI_S = {
  nodes: [
    [0.36, 0.58, 8, "note", "M", 0],
    [0.76, 0.3, 5, "note", "A", 2],
  ] as readonly MiniNode[],
  edges: [[0, 1]] as readonly (readonly [number, number])[],
};

export const MINI = {
  nodes: [
    [0.5, 0.52, 9.5, "note", "M", 0],
    [0.2, 0.3, 6, "note", "A", 1],
    [0.82, 0.3, 6.5, "note", "P", 2],
    [0.24, 0.78, 5, "note", "B", 1],
    [0.8, 0.76, 4.4, "tag", "#", -1],
    [0.56, 0.14, 4.2, "ghost", "C", -1],
  ] as readonly MiniNode[],
  edges: [
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
    [2, 5],
    [1, 3],
  ] as readonly (readonly [number, number])[],
};

export function paintMini(cv: HTMLCanvasElement, key: NodeStyleId, C: ThemeColors): void {
  const st = nodeStyleOf(key);
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  if (!w) return;
  if (cv.width !== Math.round(w * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  const c = cv.getContext("2d");
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  const M = w < 90 ? MINI_S : MINI;
  const P = M.nodes.map((n) => [n[0] * w, n[1] * h] as const);
  c.strokeStyle = C.line;
  c.lineWidth = 1;
  c.globalAlpha = 0.8;
  c.beginPath();
  for (const [a, b] of M.edges) {
    c.moveTo(P[a]![0], P[a]![1]);
    c.lineTo(P[b]![0], P[b]![1]);
  }
  c.stroke();
  c.globalAlpha = 1;
  M.nodes.forEach((m, i) => {
    const n = { kind: m[3], t: m[4], deg: i === 0 ? 5 : 2 };
    const r = Math.max(st.min && m[3] === "note" ? st.min * 0.8 : 0, m[2] * st.scale * 0.92);
    st.paint(c, n, P[i]![0], P[i]![1], r, {
      col: i === 0 && M === MINI ? C.accent : m[5] >= 0 ? C.g[m[5]]! : C.node,
      C,
      k: 1,
      seed: i === 0 && M === MINI,
      open: M === MINI ? i === 2 : i === 1,
      pulse: null,
    });
  });
}
