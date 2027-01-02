// Strada più corta nel grafo grande: strato di disegno, inquadratura, pillola `.gp-pill`
// e gesto Maiusc+clic / Maiusc+Invio (portato da `PLAN-ui/src/vicini.js` 321–399, Piano 5 T20).

import { onLanguage, plural, t } from "../i18n/strings";
import { pageName } from "../rules/mirrored";
import { reducedMotion } from "../theme/reduced-motion";
import { iconEl } from "../ui/icons";
import type { Lifetime } from "../ui/lifetime";
import { notify } from "../ui/notify";
import { Race } from "../ui/race";
import { attachTooltip } from "../ui/tooltip";
import { fitOf } from "./camera";
import type { GrafoChart } from "./chart";
import type { Graphics } from "./looks";
import { arrowHead, EG, edgeGeom, HEAD_L, HEAD_N } from "./paint/edges";
import type { NodeStyle, PathIx, PathLayer, ThemeColors } from "./paint/types";
import { clearPath, currentPath, findPath, onPathChange, setPath, shown, type GraphPath } from "./path";
import type { World } from "./sim";

export interface PathViewOptions {
  readonly stage: HTMLElement;
  readonly chart: GrafoChart;
  readonly isLocalScope: () => boolean;
  readonly switchToAllScope: () => void;
  readonly seedNote: () => string | null;
  readonly lifetime: Lifetime;
}

export interface PathView {
  readonly layer: PathLayer;
  pathTo(index: number): void;
  clear(): boolean;
  onRebuild(): void;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export function createPathView(options: PathViewOptions): PathView {
  const { stage, chart, isLocalScope, switchToAllScope, seedNote, lifetime } = options;
  const race = new Race();
  lifetime.add(() => race.cancel());

  // Il grafo disegnato resta quello di quando si è aperto finché non lo si
  // aggiorna: una nota rinominata nel frattempo vi sta ancora col nome di prima.
  const drawnAs = new Map<string, string>();
  const namedNow = new Map<string, string>();
  const noteRenamed = (from: string, to: string): void => {
    const drawn = drawnAs.get(from) ?? from;
    drawnAs.delete(from);
    drawnAs.set(to, drawn);
    namedNow.set(drawn, to);
  };

  let cachedPath: GraphPath | null = null;
  let cachedWorld: World | null = null;
  let cachedIx: PathIx | null = null;
  let t0 = 0;
  let pillEl: HTMLDivElement | null = null;
  let pillTooltips: (() => void)[] = [];

  const clearPillTooltips = () => {
    for (const off of pillTooltips) off();
    pillTooltips = [];
  };

  const removePill = () => {
    clearPillTooltips();
    if (pillEl) {
      pillEl.remove();
      pillEl = null;
    }
  };
  lifetime.add(removePill);

  const computeIx = (): PathIx | null => {
    const P = currentPath();
    if (!P) return null;
    const s = chart.state();
    if (cachedPath === P && cachedWorld === s.w) {
      return cachedIx?.ok ? cachedIx : null;
    }
    cachedPath = P;
    cachedWorld = s.w;
    const w = s.w;
    const ix = P.ids.map((id) => s.idx.get(drawnAs.get(id) ?? id));
    const ok = ix.every((i) => i !== undefined);
    const set = new Set<number>(ix.filter((i): i is number => i !== undefined));
    const end = new Set<number>();
    if (ix[0] !== undefined) end.add(ix[0]);
    const last = ix[ix.length - 1];
    if (last !== undefined) end.add(last);

    const edges: number[][] = [];
    for (let j = 0; j < ix.length - 1; j++) {
      const a = ix[j];
      const b = ix[j + 1];
      const list: number[] = [];
      if (a !== undefined && b !== undefined) {
        for (let e = 0; e < w.m; e++) {
          if (
            !w.soft[e] &&
            ((w.ea[e] === a && w.eb[e] === b) || (w.ea[e] === b && w.eb[e] === a))
          ) {
            list.push(e);
          }
        }
      }
      edges.push(list);
    }

    cachedIx = { ix, set, end, edges, ok };
    return ok ? cachedIx : null;
  };

  const titleOf = (id: string): string => {
    const s = chart.state();
    const idx = drawnAs.has(id) ? undefined : s.idx.get(id);
    if (idx !== undefined && s.meta[idx]?.t) return s.meta[idx]!.t;
    return pageName(id);
  };

  const renderPill = () => {
    const P = currentPath();
    if (!P) {
      removePill();
      return;
    }
    const ix = computeIx();
    if (!ix) {
      removePill();
      return;
    }
    const doc = stage.ownerDocument;
    if (!pillEl) {
      pillEl = doc.createElement("div");
      pillEl.className = "gp-pill";
      pillEl.setAttribute("role", "status");
      stage.append(pillEl);
      pillEl.addEventListener("click", (ev) => {
        if (ev.target instanceof Element && ev.target.closest('[data-gp="x"]')) {
          clear();
          stage.focus({ preventScroll: true });
        }
      });
      if (!reducedMotion() && typeof pillEl.animate === "function") {
        pillEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
      }
    }

    clearPillTooltips();
    pillEl.textContent = "";

    const ids = P.ids;
    const L = Math.max(0, ids.length - 1);
    const titles = ids.map(titleOf);
    const stepsText = plural(L, "grafo.path.steps.one", "grafo.path.steps.other");

    const routeIc = iconEl("grafo-route");
    if (routeIc) pillEl.append(routeIc);

    const textSpan = doc.createElement("span");
    textSpan.className = "gp-t";
    const firstB = doc.createElement("b");
    firstB.textContent = titles[0] ?? "";
    const lastB = doc.createElement("b");
    lastB.textContent = titles[L] ?? "";
    const mid = L === 1 ? " → " : L === 2 ? ` → ${titles[1] ?? ""} → ` : " → … → ";
    textSpan.append(firstB, doc.createTextNode(mid), lastB);
    pillTooltips.push(attachTooltip(textSpan, titles.join(" → ")));

    const stepsSpan = doc.createElement("span");
    stepsSpan.className = "gp-n";
    stepsSpan.textContent = stepsText;

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.dataset.gp = "x";
    closeBtn.setAttribute("aria-label", t("grafo.path.remove"));
    const closeIc = iconEl("close");
    if (closeIc) closeBtn.append(closeIc);
    pillTooltips.push(attachTooltip(closeBtn, t("grafo.path.remove.tip")));

    pillEl.append(textSpan, stepsSpan, closeBtn);
    pillEl.setAttribute(
      "aria-label",
      t("grafo.path.aria", {
        chain: titles.join(t("grafo.path.aria_sep")),
        steps: stepsText,
      }),
    );
  };

  const layer: PathLayer = {
    frame: false,
    ix: computeIx,
    bounds(P: PathIx): [number, number, number, number] {
      const s = chart.state();
      const w = s.w;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const i of P.set) {
        const r = (w.r[i] ?? 6) + 30;
        const x = w.x[i] ?? 0;
        const y = w.y[i] ?? 0;
        if (x - r < x0) x0 = x - r;
        if (x + r > x1) x1 = x + r;
        if (y - r < y0) y0 = y - r;
        if (y + r + 18 > y1) y1 = y + r + 18;
      }
      if (!Number.isFinite(x0)) return [-60, -60, 60, 60];
      const mw = Math.max(0, (s.W - 150) / 1.15);
      const mh = Math.max(0, (s.H - 150) / 1.15);
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const hw = Math.max(x1 - x0, mw) / 2;
      const hh = Math.max(y1 - y0, mh) / 2;
      return [cx - hw, cy - hh, cx + hw, cy + hh];
    },
    draw(
      c: CanvasRenderingContext2D,
      C: ThemeColors,
      ew: number,
      hs: number,
      batch: boolean,
      sway: number,
      gfx: Graphics,
      now: number,
      rm: boolean,
    ): boolean {
      const P = computeIx();
      if (!P) return false;
      const s = chart.state();
      const w = s.w;
      const L = P.ix.length - 1;
      if (L <= 0) return false;
      const T = rm ? 1 : clamp((now - t0) / (180 * L + 260), 0, 1);
      const pad = 3 + (HEAD_L - HEAD_N) * hs * 1.15;

      for (let j = 0; j < L; j++) {
        const u0 = clamp(T * L - j, 0, 1);
        const u = 1 - (1 - u0) ** 2;
        if (u <= 0) continue;
        const a = P.ix[j];
        for (const e of P.edges[j] ?? []) {
          const len = edgeGeom(s, e, batch ? 0 : gfx.edgeCurvature, batch ? 0 : sway, pad);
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
          const fromA = w.ea[e] === a;

          if (u < 0.999) {
            if (fromA) {
              const qx = x0 + (cx - x0) * u;
              const qy = y0 + (cy - y0) * u;
              const rx = cx + (x1 - cx) * u;
              const ry = cy + (y1 - cy) * u;
              x1 = qx + (rx - qx) * u;
              y1 = qy + (ry - qy) * u;
              cx = qx;
              cy = qy;
            } else {
              const v = 1 - u;
              const qx = x0 + (cx - x0) * v;
              const qy = y0 + (cy - y0) * v;
              const rx = cx + (x1 - cx) * v;
              const ry = cy + (y1 - cy) * v;
              x0 = qx + (rx - qx) * v;
              y0 = qy + (ry - qy) * v;
              cx = rx;
              cy = ry;
            }
          }

          const al = Math.min(s.a[w.ea[e]!] ?? 1, s.a[w.eb[e]!] ?? 1);
          c.strokeStyle = C.accent;
          c.globalAlpha = 0.2 * al;
          c.lineWidth = ew * 2 + 6;
          c.beginPath();
          c.moveTo(x0, y0);
          c.quadraticCurveTo(cx, cy, x1, y1);
          c.stroke();

          c.globalAlpha = al;
          c.lineWidth = ew * 2.1;
          c.beginPath();
          c.moveTo(x0, y0);
          c.quadraticCurveTo(cx, cy, x1, y1);
          c.stroke();

          if (u >= 0.999 && len > 30) {
            c.fillStyle = C.accent;
            arrowHead(
              c,
              ex + tx * (HEAD_L - HEAD_N) * hs * 1.15,
              ey + ty * (HEAD_L - HEAD_N) * hs * 1.15,
              tx,
              ty,
              hs * 1.15,
            );
          }
        }
      }
      c.globalAlpha = 1;
      return T < 1;
    },
    rings(c: CanvasRenderingContext2D, st: NodeStyle): void {
      const P = computeIx();
      if (!P) return;
      const s = chart.state();
      for (const i of P.end) {
        const al = s.a[i] ?? 0;
        if (al < 0.05) continue;
        const meta = s.meta[i];
        if (!meta) continue;
        c.globalAlpha = al;
        c.beginPath();
        st.shape(c, meta, s.sx[i]!, s.sy[i]!, s.rr[i]! + 6);
        c.lineWidth = 2;
        c.strokeStyle = s.C.accent;
        c.stroke();
      }
      c.globalAlpha = 1;
    },
  };

  const hide = () => {
    layer.frame = false;
    removePill();
    chart.state().labels.labDirty = true;
    chart.kick(0);
  };

  const apply = () => {
    const P = currentPath();
    if (!P) {
      hide();
      return;
    }
    const ix = computeIx();
    if (!ix) {
      hide();
      if (isLocalScope()) {
        if (!shown.has(P)) switchToAllScope();
      } else if (!shown.has(P)) {
        notify(t("grafo.path.not_in_graph"));
        shown.add(P);
      }
      return;
    }
    shown.add(P);
    const s = chart.state();
    layer.frame = true;
    t0 = performance.now();
    s.follow = true;
    if (s.W > 0 && s.H > 0) {
      const to = fitOf(layer.bounds(ix), s.W, s.H);
      if (reducedMotion()) {
        s.cam = to;
        s.to = null;
      } else {
        s.to = to;
      }
    }
    s.labels.labDirty = true;
    renderPill();
    chart.kick(0);
  };

  lifetime.add(onPathChange((path, renamed) => {
    if (renamed) {
      // La strada è la stessa: cambia il nome nella pillola, non l'inquadratura.
      noteRenamed(renamed.from, renamed.to);
      if (pillEl && path?.ids.includes(renamed.to)) renderPill();
      return;
    }
    // Una strada tolta o messa da altrove vince su quella ancora in cerca.
    race.cancel();
    apply();
  }));
  lifetime.add(
    onLanguage(() => {
      if (currentPath()) renderPill();
    }),
  );

  const pathTo = (index: number) => {
    const s = chart.state();
    const m = s.meta[index];
    if (!m) return;
    if (m.kind !== "note" || m.fake) {
      notify(t("grafo.path.only_notes"));
      return;
    }
    const seed = seedNote();
    if (!seed) {
      notify(t("grafo.path.open_first"));
      return;
    }
    const target = namedNow.get(m.id) ?? m.id;
    if (seed === target) {
      notify(t("grafo.path.same_note", { title: m.t }));
      return;
    }
    void race.last(async (expected) => {
      const res = await expected(findPath(seed, target).catch(() => null));
      if (!res) {
        notify(t("grafo.state.error"), "guasto");
        return;
      }
      if ("miss" in res) {
        if (res.miss === "none") {
          notify(t("grafo.path.none_between", { from: titleOf(seed), to: m.t }));
        } else if (res.miss === "same") {
          notify(t("grafo.path.same_note", { title: m.t }));
        } else {
          notify(t("grafo.path.only_notes"));
        }
        return;
      }
      setPath(res);
    });
  };

  const clear = (): boolean => {
    // Una strada ancora in cerca non si accende dopo che la si è tolta.
    race.cancel();
    if (!currentPath()) return false;
    clearPath();
    return true;
  };

  // Chi crea la vista chiama sempre `onRebuild()` subito dopo.
  const onRebuild = () => {
    cachedWorld = null;
    apply();
  };

  return { layer, pathTo, clear, onRebuild };
}
