// Gesti del puntatore e della tastiera sulla tela del grafo
// (portati da `PLAN-ui/graph.js` righe 479–541, T17).
import type { Lifetime } from "../ui/lifetime";
import { toWorld } from "./camera";
import type { GrafoChart } from "./chart";
import { drawR } from "./paint/scene";
import { nodeStyleOf } from "./paint/styles";
import { clampN, WOB, worldNear } from "./sim";
import { setToolField, triggerShock } from "./tools";

export interface GestureHost {
  readonly stage: HTMLElement;
  readonly chart: GrafoChart;
  readonly onPathTo?: (index: number) => void;
  readonly onClearPath?: () => boolean;
}

interface DownState {
  i: number;
  middlePin: number;
  x: number;
  y: number;
  cx: number;
  cy: number;
  moved: boolean;
  tool: boolean;
  track: [number, number, number][];
}

const ARROW_DIRS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowUp: [0, -1],
};

function safeCapture(el: HTMLElement, pointerId: number): void {
  try {
    if (typeof el.setPointerCapture === "function") el.setPointerCapture(pointerId);
  } catch {
    // puntatore sintetico o ambiente di test senza capture
  }
}

const CONTROLS = "button, input, select, textarea, a[href], [role=button], [role=slider], [role=radio], [role=tab], [contenteditable]";

function insideOverlay(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(".glegend, .gp-pill") !== null;
}

export function attachGraphGestures(host: GestureHost, lifetime: Lifetime): void {
  const { stage, chart } = host;
  let down: DownState | null = null;

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = stage.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const hit = (x: number, y: number): number => {
    const s = chart.state();
    if (!s.w.n) return -1;
    const [wx, wy] = toWorld(s.cam, s.W, s.H, x, y);
    const st = nodeStyleOf(s.conf.nodeStyle);
    return worldNear(s.w, wx, wy, 7 / s.cam.k, (i) => drawR(s, i, st) / s.cam.k);
  };

  const isFieldMode = (): boolean => {
    const s = chart.state();
    return s.mode === "modifica" && s.tool !== "hand";
  };

  lifetime.listen(stage, "pointermove", (e) => {
    const s = chart.state();
    const [x, y] = at(e);
    if (!down) {
      if (isFieldMode()) {
        s.toolAt = { x, y, down: false };
        if (s.hover >= 0) {
          s.hover = -1;
          chart.refreshSay();
        }
        chart.kick(0);
        return;
      }
      if (e.pointerType === "touch") return;
      const i = hit(x, y);
      if (i !== s.hover) {
        s.hover = i;
        stage.style.cursor = i >= 0 ? (s.mode === "modifica" ? "grab" : "pointer") : "";
        chart.refreshSay();
        chart.kick(0);
      }
      return;
    }

    const now = performance.now();
    down.track.push([x, y, now]);
    while (down.track.length > 2 && now - down.track[0]![2] > 90) down.track.shift();

    if (down.tool) {
      setToolField(s, x, y, true);
      chart.kick(0.25);
      return;
    }

    const dx = x - down.x;
    const dy = y - down.y;
    if (!down.moved && Math.hypot(dx, dy) > (down.i >= 0 ? 3 : 4)) {
      down.moved = true;
      if (down.i >= 0) {
        s.wv[down.i] = (s.wv[down.i] ?? 0) + 0.35 * WOB.omega * 0.6;
        stage.style.cursor = "grabbing";
      }
    }
    if (!down.moved) return;

    if (down.i >= 0) {
      const [wx, wy] = toWorld(s.cam, s.W, s.H, x, y);
      s.w.drag = down.i;
      s.w.px = wx;
      s.w.py = wy;
      chart.kick(0.3);
    } else {
      s.cam.x = down.cx - dx / s.cam.k;
      s.cam.y = down.cy - dy / s.cam.k;
      s.to = null;
      s.follow = false;
      s.panned = true;
      chart.kick(0);
    }
  });

  lifetime.listen(stage, "pointerdown", (e) => {
    if (insideOverlay(e.target)) return;
    const s = chart.state();
    const [x, y] = at(e);
    const fieldMode = isFieldMode();

    if (e.button === 1 || (e.button === 0 && e.shiftKey && fieldMode)) {
      e.preventDefault();
      const middlePin = e.button === 1 && s.mode === "modifica" ? hit(x, y) : -1;
      safeCapture(stage, e.pointerId);
      down = { i: -1, middlePin, x, y, cx: s.cam.x, cy: s.cam.y, moved: false, tool: false, track: [[x, y, performance.now()]] };
      s.down = true;
      return;
    }
    if (e.button !== 0) return;
    if (fieldMode) {
      safeCapture(stage, e.pointerId);
      if (s.tool === "wave") { triggerShock(s, x, y); chart.kick(0.5); return; }
      setToolField(s, x, y, true);
      down = { i: -1, middlePin: -1, x, y, cx: s.cam.x, cy: s.cam.y, moved: true, tool: true, track: [[x, y, performance.now()]] };
      s.down = true;
      chart.kick(0.3);
      return;
    }
    const i = hit(x, y);
    safeCapture(stage, e.pointerId);
    down = { i, middlePin: -1, x, y, cx: s.cam.x, cy: s.cam.y, moved: false, tool: false, track: [[x, y, performance.now()]] };
    s.down = true;
  });

  lifetime.listen(stage, "pointerup", (e) => {
    const d = down;
    if (!d) return;
    const s = chart.state();
    down = null;
    s.down = false;
    stage.style.cursor = "";

    if (d.tool) {
      s.w.tool = null;
      if (s.toolAt) s.toolAt = { ...s.toolAt, down: false };
      chart.kick(0.25);
      return;
    }

    if (d.moved && d.i >= 0) {
      const id = s.meta[d.i]?.id;
      s.w.drag = -1;
      if (s.mode === "modifica") {
        if (id) chart.select(id);
        s.w.vx[d.i] = 0;
        s.w.vy[d.i] = 0;
        chart.kick(0.3);
      } else if (!s.reduced) {
        const a = d.track[0];
        const b = d.track[d.track.length - 1];
        const now = performance.now();
        if (a && b && b[2] - a[2] > 8 && now - b[2] < 60) {
          const dtMs = b[2] - a[2];
          const vx = clampN((((b[0] - a[0]) / dtMs) * 1000) / s.cam.k * 0.6, -900, 900);
          const vy = clampN((((b[1] - a[1]) / dtMs) * 1000) / s.cam.k * 0.6, -900, 900);
          s.w.vx[d.i] = vx;
          s.w.vy[d.i] = vy;
        } else {
          s.w.vx[d.i] = 0;
          s.w.vy[d.i] = 0;
        }
        chart.kick(0.3);
      }
      return;
    }

    if (!d.moved) {
      if (d.middlePin >= 0) {
        const id = s.meta[d.middlePin]?.id;
        if (id && s.mode === "modifica") {
          chart.pin(id);
          chart.select(id);
        }
      } else if (d.i >= 0) {
        const id = s.meta[d.i]?.id;
        if (!id) return;
        if (s.mode === "modifica") chart.select(id);
        else if (e.shiftKey) host.onPathTo?.(d.i);
        else chart.pick(id, e.ctrlKey || e.metaKey);
      } else {
        if (s.focus >= 0) { s.focus = -1; chart.refreshSay(); }
        if (s.sel >= 0) chart.select(null);
        chart.kick(0);
      }
    }
  });

  lifetime.listen(stage, "pointercancel", () => {
    const s = chart.state();
    down = null;
    s.down = false;
    s.w.drag = -1;
    s.w.tool = null;
    stage.style.cursor = "";
  });

  lifetime.listen(stage, "pointerleave", () => {
    if (down) return;
    const s = chart.state();
    if (s.hover >= 0) {
      s.hover = -1;
      chart.refreshSay();
    }
    s.toolAt = null;
    chart.kick(0);
  });

  lifetime.listen(
    stage,
    "wheel",
    (e) => {
      e.preventDefault();
      const [x, y] = at(e);
      const factor = Math.exp(-clampN(e.deltaY, -160, 160) * (e.ctrlKey ? 0.01 : 0.0016));
      chart.zoomBy(factor, x, y, false);
    },
    { passive: false },
  );

  lifetime.listen(stage, "auxclick", (e) => {
    if (e.button === 1 && !insideOverlay(e.target)) e.preventDefault();
  });

  lifetime.listen(stage, "dblclick", (e) => {
    if (insideOverlay(e.target) || isFieldMode()) return;
    const [x, y] = at(e);
    if (hit(x, y) < 0) chart.fitAll(true);
  });

  lifetime.listen(stage, "keydown", (e) => {
    // I tasti del grafo valgono sul grafo, non sui controlli sopra di lui: la
    // legenda, la plancia, la pastiglia della strada tengono Invio, Spazio e
    // frecce come ogni pulsante o cursore. Il simulatore (`graph.js` 528) non
    // guarda dove cade il tasto, e Invio su un gruppo della legenda non lo
    // isolava.
    if (e.target !== stage && e.target instanceof Element && e.target.closest(CONTROLS)) return;
    const s = chart.state();
    const k = e.key;
    // Le lettere e i segni del grafo valgono da soli: con Ctrl, Cmd o Alt il
    // tasto è una scorciatoia dell'app (Ctrl+Maiusc+P apre la tavolozza, e in
    // Modifica fissava invece il nodo a fuoco) o del sistema.
    if ((e.ctrlKey || e.metaKey || e.altKey) && k.length === 1 && k !== " ") return;
    const dir = ARROW_DIRS[k];
    if (dir) {
      const w = s.w;
      if (!w.n) return;
      const from = s.focus >= 0 ? s.focus : s.seed >= 0 ? s.seed : 0;
      if (s.focus < 0) {
        s.focus = from;
      } else {
        const [ux, uy] = dir;
        let best = -1;
        let bs = 1e18;
        for (let i = 0; i < w.n; i++) {
          if (i === from) continue;
          const dx = w.x[i]! - w.x[from]!;
          const dy = w.y[i]! - w.y[from]!;
          const along = dx * ux + dy * uy;
          const off = Math.abs(dx * uy - dy * ux);
          if (along > 4) {
            const sc = along + off * 2.2;
            if (sc < bs) {
              bs = sc;
              best = i;
            }
          }
        }
        if (best >= 0) s.focus = best;
      }
      const i = s.focus;
      const px = (w.x[i]! - s.cam.x) * s.cam.k + s.W / 2;
      const py = (w.y[i]! - s.cam.y) * s.cam.k + s.H / 2;
      if (px < 60 || py < 60 || px > s.W - 60 || py > s.H - 70) {
        s.follow = false;
        s.to = { x: w.x[i]!, y: w.y[i]!, k: s.cam.k };
      }
    } else if (k === "Enter" || k === " ") {
      if (s.focus >= 0) {
        const id = s.meta[s.focus]?.id;
        if (id) {
          if (s.mode === "modifica") chart.select(id);
          else if (e.shiftKey && k === "Enter") host.onPathTo?.(s.focus);
          else chart.pick(id, e.ctrlKey || e.metaKey);
        }
      }
    } else if ((k === "p" || k === "P") && s.mode === "modifica") {
      if (s.focus >= 0) {
        const id = s.meta[s.focus]?.id;
        if (id) chart.pin(id);
      }
    } else if (k === "+" || k === "=") chart.zoomBy(1.25, undefined, undefined, true);
    else if (k === "-") chart.zoomBy(0.8, undefined, undefined, true);
    else if (k === "f" || k === "F" || k === "0") chart.fitAll(true);
    else if (k === "Escape") {
      if (s.focus >= 0 || s.sel >= 0) {
        s.focus = -1;
        if (s.sel >= 0) chart.select(null);
      } else if (!host.onClearPath?.()) {
        return;
      }
    } else return;
    e.preventDefault();
    e.stopPropagation();
    chart.refreshSay();
    chart.kick(0);
  });

  lifetime.listen(stage, "blur", () => {
    const s = chart.state();
    if (s.focus >= 0) {
      s.focus = -1;
      chart.refreshSay();
      chart.kick(0);
    }
  });
}
