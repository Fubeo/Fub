// Istanza del grafo: ciclo di vita, montaggio, tema, moto ridotto, fotogrammi e comandi
// (portato da `PLAN-ui/graph.js` righe 36–38, 109–115, 410–474, T10).
// Nessuno stato di modulo: ogni grafo è un'istanza indipendente.
import { plural, t } from "../i18n/strings";
import type { GraphCount, GraphMode } from "../panels/graph-pane";
import { createFramePacer, type FramePacer } from "../theme/frame-rate";
import { onReducedMotionChange, reducedMotion } from "../theme/reduced-motion";
import { buildGraph } from "./build";
import { fitOf, graphBounds, scaleCameraForWidth } from "./camera";
import type { GraphConf } from "./config";
import { calm, jump, kick as kickState, stepFrame } from "./frame";
import type { NodeStyleId } from "./looks";
import { drawGraph } from "./paint/draw";
import { hlSync, matchSet } from "./paint/scene";
import { colorKey, themeColors } from "./paint/styles";
import type { NodeMeta, PathLayer } from "./paint/types";
import type { GraphPayload } from "./payload";
import { alive, clampN, WOB, worldMake, worldSettle, worldStep, worldWake } from "./sim";
import { createGraphState, type GraphState, type PhaseKind } from "./state";
import type { ToolId } from "./tools-spec";

export interface ChartMeter {
  nodes: number;
  links: number;
  ms: number;
  fps: number;
  eco: number;
  asleep: boolean;
  paused: boolean;
  alive: boolean;
}

export interface GrafoChartEvents {
  say(text: string): void;
  count(c: GraphCount): void;
  groups(names: readonly string[]): void;
  phase(p: PhaseKind): void;
  meter(m: ChartMeter): void;
  select(id: string | null): void;
  pins(n: number): void;
  pick(node: NodeMeta, beside: boolean): void;
  focus(id: string | null): void;
}

/// Ciò che un grafo ricorda di sé fra due montaggi: dove stanno i nodi e quali
/// sono fissati.
export interface GraphLayout {
  at: ReadonlyMap<string, [number, number]>;
  pins: ReadonlySet<string>;
}

export interface GrafoChartOptions {
  conf: GraphConf;
  events: GrafoChartEvents;
  clock?: () => number;
  schedule?: (run: FrameRequestCallback) => number;
  cancel?: (id: number) => void;
  pacer?: FramePacer;
  path?: PathLayer;
  layout?: GraphLayout;
}

export interface GrafoChart {
  mount(stage: HTMLElement): void;
  unmount(): void;
  setData(payload: GraphPayload): void;
  setSeed(id: string | null): void;
  setOpen(ids: ReadonlySet<string>): void;
  setConf(conf: GraphConf): void;
  tryStyle(id: NodeStyleId | null): void;
  setMode(mode: GraphMode): void;
  setTool(id: ToolId): void;
  setPaused(on: boolean): void;
  step(): void;
  setSpeed(v: number): void;
  setLoad(n: number): void;
  warm(): void;
  reheat(): void;
  shuffle(): void;
  kick(t?: number): void;
  unpinAll(): string[];
  pin(id: string, on?: boolean): void;
  select(id: string | null): void;
  pick(id: string, beside: boolean): void;
  zoomBy(f: number, x?: number, y?: number, animate?: boolean): void;
  fitAll(animate?: boolean): void;
  resize(): void;
  refreshSay(): void;
  focusNode(id: string | null): void;
  focusedNode(): string | null;
  setFilter(q: string): void;
  isolateGroup(g: number | null): void;
  setPath(layer: PathLayer | null): void;
  setA11yLabel(text: string): void;
  nodeCount(): number;
  snapshot(): GraphLayout;
  pulse(): { data: Float32Array; at: number };
  state(): GraphState;
}

function formatNodeSays(s: GraphState, i: number, payload: GraphPayload | null): string {
  const m = s.meta[i];
  if (!m) return "";
  const title = m.t || t("grafo.say.fake");
  let detail: string;
  if (m.kind === "note") {
    const links = plural(m.deg, "grafo.say.links.one", "grafo.say.links.other");
    const group = payload?.groups[m.id] ?? "";
    detail = group ? `${links} · ${group}` : links;
  } else if (m.kind === "tag") {
    detail = t("grafo.say.tag");
  } else if (m.kind === "file") {
    detail = t("grafo.say.file");
  } else {
    detail = t("grafo.say.ghost");
  }
  const pinned = s.w.fixed[i] ? ` · ${t("grafo.say.pinned")}` : "";
  return `${title} · ${detail}${pinned}`;
}

export function createGrafoChart(options: GrafoChartOptions): GrafoChart {
  const s = createGraphState(options.conf, options.layout);
  if (options.path) s.path = options.path;
  const events = options.events;
  const clock = options.clock ?? (() => performance.now());
  const schedule = options.schedule ?? ((run) => requestAnimationFrame(run));
  const cancel = options.cancel ?? ((id) => cancelAnimationFrame(id));
  const pacer = options.pacer ?? createFramePacer();

  let stage: HTMLElement | null = null;
  let bgCanvas: HTMLCanvasElement | null = null;
  let mainCanvas: HTMLCanvasElement | null = null;
  let bgCtx: CanvasRenderingContext2D | null = null;
  let mainCtx: CanvasRenderingContext2D | null = null;
  let payload: GraphPayload | null = null;
  let rafId = 0;
  let jumpTimer: ReturnType<typeof setTimeout> | 0 = 0;
  let lastMeterAt = -Infinity;
  let resizeObserver: ResizeObserver | null = null;
  let themeObserver: MutationObserver | null = null;
  let darkMedia: MediaQueryList | null = null;
  let darkListener: (() => void) | null = null;
  let offReduced: (() => void) | null = null;
  let mounted = false;

  const measureText = (text: string, font: string): number => {
    if (!mainCtx) return text.length * 7;
    mainCtx.font = font;
    return mainCtx.measureText(text).width;
  };

  function emitMeter(now: number, force = false): void {
    if (!force && now - lastMeterAt < 250) return;
    lastMeterAt = now;
    events.meter({
      nodes: s.w.n,
      links: s.w.m,
      ms: s.asleep ? 0 : s.ms,
      fps: Math.round(Math.min(s.fps, 240)),
      eco: s.w.eco,
      asleep: s.asleep,
      paused: s.paused,
      alive: alive(s.conf.physics),
    });
  }

  function clearJump(): void {
    if (jumpTimer) {
      clearTimeout(jumpTimer);
      jumpTimer = 0;
    }
  }

  function scheduleFrame(): void {
    if (!mounted || rafId || s.W <= 0 || s.H <= 0) return;
    rafId = schedule(onFrame);
  }

  function runJump(alpha: number): void {
    clearJump();
    const w = s.w;
    const done = jump(s, alpha, { clock });
    if (!done && w.alpha > 1e-7) {
      jumpTimer = setTimeout(() => {
        jumpTimer = 0;
        if (mounted && s.w === w && s.reduced) runJump(1e-6);
      }, 24);
      return;
    }
    scheduleFrame();
  }

  function doKick(alpha = 0): void {
    const mode = kickState(s, alpha);
    if (mode === "jump") {
      runJump(alpha);
    } else {
      scheduleFrame();
    }
  }

  function onFrame(now: number): void {
    rafId = 0;
    if (!mounted || s.W <= 0 || s.H <= 0) {
      s.last = 0;
      pacer.pause();
      return;
    }
    if (!pacer.admit(now)) {
      rafId = schedule(onFrame);
      return;
    }
    const res = stepFrame(s, now, { max: 3, clock });
    if (res.phaseChanged) events.phase(s.phase);
    let more = res.again;
    if (res.draw && mainCtx && bgCtx) {
      if (drawGraph(s, mainCtx, bgCtx, now, s.path, measureText)) more = true;
    }
    emitMeter(now, !more);
    if (more) {
      rafId = schedule(onFrame);
    } else {
      s.last = 0;
      pacer.pause();
    }
  }

  function syncTheme(): void {
    if (!mounted || typeof getComputedStyle === "undefined") return;
    const next = themeColors(document.documentElement);
    const key = colorKey(next);
    if (key !== s.colorKey) {
      s.C = next;
      s.colorKey = key;
      s.sprites.clear();
      doKick(0);
    }
  }

  function syncSeedAndOpen(): void {
    s.seed = s.seedId !== null ? (s.idx.get(s.seedId) ?? -1) : -1;
    const open = new Set<number>();
    for (const id of s.openIds) {
      const i = s.idx.get(id);
      if (i !== undefined) open.add(i);
    }
    s.open = open;
  }

  function savePositions(): void {
    for (let i = 0; i < s.w.n; i++) {
      const m = s.meta[i];
      if (m && !m.fake) s.pos.set(m.id, [s.w.x[i]!, s.w.y[i]!]);
    }
  }

  function rebuild(heat = 0.35): void {
    if (!payload) return;
    savePositions();
    const built = buildGraph(payload, {
      conf: s.conf,
      load: s.load,
      shuffle: s.shuffle,
      pos: s.pos,
      pins: s.pins,
    });
    const n = built.w.n;
    // Sostituzione atomica del mondo: un fotogramma già in coda legge lo stato intero.
    s.w = built.w;
    s.meta = built.meta;
    s.idx = built.idx;
    s.adjO = built.adjO;
    s.adjE = built.adjE;
    s.a = built.a;
    s.groups = built.groups;
    s.ws = new Float32Array(n);
    s.wv = new Float32Array(n);
    s.wa = new Float32Array(n);
    s.sx = new Float32Array(n);
    s.sy = new Float32Array(n);
    s.rr = new Float32Array(n);
    s.hover = -1;
    s.focus = -1;
    s.sel = -1;
    s.hl = [];
    s.near.clear();
    s.labels.labDirty = true;
    syncSeedAndOpen();

    const P = s.conf.physics;
    if (n > 0 && (s.reduced || (!alive(P) && !s.ready))) {
      worldSettle(s.w, calm(P), n > 1500 ? 160 : 320, n > 1500 ? 60 : 110);
    }
    s.ready = true;
    if (s.reduced) s.a.fill(1);

    const notes = s.meta.filter((m) => m.kind === "note").length;
    events.count({ notes, links: s.w.m });
    events.groups(s.groups);

    if (n === 0) {
      s.asleep = true;
      s.hot = false;
      if (mounted && s.W > 0 && s.H > 0) doKick(0);
      return;
    }
    if (s.follow && s.W > 0 && s.H > 0) {
      s.cam = fitOf(graphBounds(s, s.path), s.W, s.H);
      s.to = null;
    }
    doKick(heat);
  }

  function resize(): void {
    if (!mounted || !stage || !bgCanvas || !mainCanvas) return;
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) {
      s.W = 0;
      s.H = 0;
      return;
    }
    const first = !s.W;
    const wider = !first && Math.abs(r.width - s.W) > 1;
    const taller = !first && Math.abs(r.height - s.H) > 1;
    // Finché la camera segue il grafo (nessuno l'ha spostata né ingrandita),
    // ogni misura nuova del palco lo riadatta: la vista dipende dalla misura
    // finale, non da quella che il palco aveva quando sono arrivati i dati
    // (la legenda e la barra che si montano dopo gli tolgono altezza).
    // Spostata a mano, la camera tiene il suo ingrandimento in proporzione.
    const refit = s.w.n > 0 && (first || (s.follow && (wider || taller)));
    if (wider && !refit) {
      s.cam = scaleCameraForWidth(s.cam, s.W, r.width);
      if (s.to) s.to = scaleCameraForWidth(s.to, s.W, r.width);
      s.panned = true;
    }
    s.W = r.width;
    s.H = r.height;
    s.dpr = Math.min(2, (typeof devicePixelRatio !== "undefined" ? devicePixelRatio : 1) || 1);
    s.sprites.clear();
    const cw = Math.round(s.W * s.dpr);
    const ch = Math.round(s.H * s.dpr);
    bgCanvas.width = cw;
    bgCanvas.height = ch;
    mainCanvas.width = cw;
    mainCanvas.height = ch;
    if (refit) {
      s.cam = fitOf(graphBounds(s, s.path), s.W, s.H);
      s.to = null;
      if (!first) {
        s.panned = true;
        s.labels.labDirty = true;
      }
    }
    doKick(0);
  }

  let toldFocus: string | null = null;

  function refreshSay(): void {
    // Chi sposta il fuoco fra i nodi (le frecce, Esc, il clic sul vuoto) passa
    // sempre di qui: la frase e il segno nell'elenco dicono la stessa nota.
    const focus = s.meta[s.focus]?.id ?? null;
    if (focus !== toldFocus) {
      toldFocus = focus;
      events.focus(focus);
    }
    const i = s.hover >= 0 ? s.hover : s.focus;
    events.say(i >= 0 && s.meta[i] ? formatNodeSays(s, i, payload) : "");
  }

  function fitAll(animate = false): void {
    if (s.W <= 0 || s.H <= 0) return;
    const target = fitOf(graphBounds(s, s.path), s.W, s.H);
    s.follow = false;
    if (animate && !s.reduced) {
      s.to = target;
    } else {
      s.cam = target;
      s.to = null;
      s.panned = true;
      s.labels.labDirty = true;
    }
    doKick(0);
  }

  function zoomBy(f: number, x = s.W / 2, y = s.H / 2, animate = false): void {
    const c = s.to ?? s.cam;
    const k = clampN(c.k * f, 0.02, 3);
    const wx = c.x + (x - s.W / 2) / c.k;
    const wy = c.y + (y - s.H / 2) / c.k;
    const to = { x: wx - (x - s.W / 2) / k, y: wy - (y - s.H / 2) / k, k };
    s.follow = false;
    if (animate && !s.reduced) {
      s.to = to;
    } else {
      s.cam = to;
      s.to = null;
      s.panned = true;
      s.labels.labDirty = true;
    }
    doKick(0);
  }

  return {
    mount(el: HTMLElement): void {
      if (mounted) return;
      mounted = true;
      stage = el;
      s.reduced = reducedMotion();

      bgCanvas = document.createElement("canvas");
      bgCanvas.className = "graph-bg";
      mainCanvas = document.createElement("canvas");
      mainCanvas.className = "graph-main";
      el.append(bgCanvas, mainCanvas);
      bgCtx = bgCanvas.getContext("2d");
      mainCtx = mainCanvas.getContext("2d");

      syncTheme();

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => resize());
        resizeObserver.observe(el);
      }
      if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
        themeObserver = new MutationObserver(() => syncTheme());
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["data-theme"],
        });
      }
      if (typeof matchMedia !== "undefined") {
        darkMedia = matchMedia("(prefers-color-scheme: dark)");
        darkListener = () => syncTheme();
        darkMedia.addEventListener("change", darkListener);
      }
      offReduced = onReducedMotionChange((rm) => {
        s.reduced = rm;
        doKick(0);
      });

      resize();
    },

    unmount(): void {
      if (!mounted) return;
      mounted = false;
      if (rafId) {
        cancel(rafId);
        rafId = 0;
      }
      clearJump();
      pacer.pause();
      s.last = 0;
      s.toolAt = null;
      s.w.tool = null;
      s.w.drag = -1;
      s.down = false;

      resizeObserver?.disconnect();
      resizeObserver = null;
      themeObserver?.disconnect();
      themeObserver = null;
      if (darkMedia && darkListener) {
        darkMedia.removeEventListener("change", darkListener);
      }
      darkMedia = null;
      darkListener = null;
      offReduced?.();
      offReduced = null;

      bgCanvas?.remove();
      mainCanvas?.remove();
      bgCanvas = null;
      mainCanvas = null;
      bgCtx = null;
      mainCtx = null;
      stage = null;
    },

    setData(next: GraphPayload): void {
      payload = next;
      rebuild(s.ready ? 0.15 : 0.35);
    },

    setSeed(id: string | null): void {
      if (s.seedId === id) return;
      s.seedId = id;
      syncSeedAndOpen();
      doKick(0);
    },

    setOpen(ids: ReadonlySet<string>): void {
      s.openIds = new Set(ids);
      syncSeedAndOpen();
      doKick(0);
    },

    setConf(conf: GraphConf): void {
      const styleChanged = s.conf.nodeStyle !== conf.nodeStyle;
      s.conf = conf;
      if (styleChanged) s.sprites.clear();
      doKick(0.25);
    },

    tryStyle(id: NodeStyleId | null): void {
      if (s.try === id) return;
      s.try = id;
      s.sprites.clear();
      doKick(0);
    },

    setMode(mode: GraphMode): void {
      if (s.mode === mode) return;
      s.mode = mode;
      if (mode === "esplora") {
        if (s.sel >= 0) {
          s.sel = -1;
          events.select(null);
        }
        s.tool = "hand";
        s.toolAt = null;
        s.w.tool = null;
        s.paused = false;
        if (s.phase) {
          s.phase = "";
          s.ema = null;
          events.phase("");
        }
      }
      doKick(0);
    },

    setTool(id: ToolId): void {
      s.tool = id;
      s.w.tool = null;
      doKick(0);
    },

    setPaused(on: boolean): void {
      s.paused = on;
      if (!on) doKick(0.1);
      else doKick(0);
    },

    step(): void {
      if (!s.paused || !s.w.n) return;
      worldWake(s.w, 0.15);
      worldStep(s.w, s.conf.physics);
      s.labels.labDirty = true;
      doKick(0);
    },

    setSpeed(v: number): void {
      s.speed = clampN(v, 0.1, 4);
      doKick(0);
    },

    setLoad(n: number): void {
      const next = Math.max(0, Math.floor(n));
      if (s.load === next) return;
      s.load = next;
      rebuild(0.35);
    },

    warm(): void {
      doKick(0.5);
    },

    reheat(): void {
      doKick(0.8);
    },

    shuffle(): void {
      s.pos.clear();
      s.pins.clear();
      events.pins(0);
      s.ready = false;
      s.shuffle++;
      s.w = worldMake(0, 0);
      s.meta = [];
      s.follow = true;
      rebuild(0.5);
    },

    kick(alpha = 0): void {
      doKick(alpha);
    },

    unpinAll(): string[] {
      const freed = [...s.pins];
      s.pins.clear();
      s.w.fixed.fill(0);
      events.pins(0);
      if (freed.length > 0) doKick(0.3);
      return freed;
    },

    pin(id: string, on?: boolean): void {
      const i = s.idx.get(id);
      if (i === undefined) return;
      const to = on === undefined ? !s.w.fixed[i] : on;
      s.w.fixed[i] = to ? 1 : 0;
      if (to) s.pins.add(id);
      else s.pins.delete(id);
      s.wv[i] = (s.wv[i] ?? 0) + 0.6 * WOB.omega * 0.6;
      events.pins(s.pins.size);
      doKick(to ? 0.1 : 0.3);
      refreshSay();
    },

    select(id: string | null): void {
      const next = id !== null ? (s.idx.get(id) ?? -1) : -1;
      if (s.sel === next) return;
      s.sel = next;
      events.select(next >= 0 ? s.meta[next]!.id : null);
      doKick(0);
    },

    pick(id: string, beside: boolean): void {
      const i = s.idx.get(id);
      if (i === undefined) return;
      const node = s.meta[i];
      if (!node) return;
      if (node.kind === "note" && !node.fake) {
        s.wv[i] = (s.wv[i] ?? 0) + 0.45 * WOB.omega * 0.6;
        doKick(0);
      }
      events.pick(node, beside);
    },

    zoomBy,
    fitAll,
    resize,
    refreshSay,

    focusNode(id: string | null): void {
      const i = id !== null ? (s.idx.get(id) ?? -1) : -1;
      s.focus = i;
      if (i >= 0) {
        s.follow = false;
        s.to = { x: s.w.x[i]!, y: s.w.y[i]!, k: Math.max(s.cam.k, 1) };
      }
      refreshSay();
      doKick(0);
    },

    focusedNode(): string | null {
      return s.focus >= 0 && s.meta[s.focus] ? s.meta[s.focus]!.id : null;
    },

    setFilter(q: string): void {
      if (s.q === q) return;
      s.q = q;
      s.litTo = matchSet(s, s.path) ? 1 : 0;
      doKick(0);
    },

    isolateGroup(g: number | null): void {
      if (s.only === g) return;
      s.only = g;
      s.litTo = matchSet(s, s.path) ? 1 : 0;
      doKick(0);
    },

    setPath(layer: PathLayer | null): void {
      s.path = layer;
      hlSync(s);
      s.litTo = matchSet(s, s.path) ? 1 : 0;
      doKick(0);
    },

    setA11yLabel(text: string): void {
      if (stage) stage.setAttribute("aria-label", text);
    },

    nodeCount(): number {
      return s.w.n;
    },

    snapshot(): GraphLayout {
      savePositions();
      const at = new Map<string, [number, number]>();
      for (const [id, pt] of s.pos) at.set(id, [pt[0], pt[1]]);
      return { at, pins: new Set(s.pins) };
    },

    pulse(): { data: Float32Array; at: number } {
      return { data: s.pulse, at: s.pulseAt };
    },

    state(): GraphState {
      return s;
    },
  };
}
