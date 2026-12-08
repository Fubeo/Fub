// Plancia «Modifica» del grafo (portata da `PLAN-ui/graph-edit.js`, Piano 5 T11).
// Preset vivi, quattro manopole in vista, regolazioni avanzate a sezioni, strumenti, tempo e scheda nodo.

import { seedOf } from "../grafo/build";
import { KNOB_RANGES, type GraphConf } from "../grafo/config";
import { useGrafoIcons } from "../grafo/icons";
import { lookOf, type GraphArrows, type Graphics, type NodeStyleId } from "../grafo/looks";
import { baseR } from "../grafo/paint/scene";
import { paintMini, STYLE_KEYS, TAU } from "../grafo/paint/styles";
import type { NodeMeta, ThemeColors } from "../grafo/paint/types";
import {
  PRESETS,
  PRESET_IDS,
  worldCanRest,
  worldLand,
  worldMake,
  worldPrep,
  worldSettle,
  worldStep,
  worldWake,
  type PhysicsConfig,
  type PresetId,
  type World,
} from "../grafo/sim";
import { TOOL_ICON, TOOL_IDS, type ToolId } from "../grafo/tools-spec";
import { onLanguage, plural, resolvedLanguage, t, type Key } from "../i18n/strings";
import { createSegm, type SegmHandle } from "../kit/segm";
import { rovingToolbar, type RovingToolbar } from "../kit/toolbar-keys";
import { animate, enter } from "../moto";
import { onReducedMotionChange, reducedMotion } from "../theme/reduced-motion";

const isReduced = (): boolean =>
  reducedMotion() || (typeof document !== "undefined" && document.documentElement.dataset.motion === "reduced");
import { iconEl } from "../ui/icons";
import { Lifetime } from "../ui/lifetime";
import { attachTooltip, setTooltip } from "../ui/tooltip";
import { createKnobElement, wireKnobs, type KnobSpec } from "./graph-bench-knob";
import { switchInput } from "./settings-fields";

export type PhaseKind = "" | "solido" | "liquido" | "gas";
export type BenchStateKind = "moto" | "fermo" | "pausa";

export interface BenchHost {
  conf(): GraphConf;
  setConf(next: GraphConf, o?: { preview?: boolean }): void;
  selected(): NodeMeta | null;
  pinnedCount(): number;
  isPinned?(id: string): boolean;
  nodeDetail?(node: NodeMeta): string;
  tool(): ToolId;
  setTool(id: ToolId): void;
  paused(): boolean;
  setPaused(on: boolean): void;
  step(): void;
  speed(): number;
  setSpeed(v: number): void;
  load(): number;
  setLoad(n: number): void;
  warm(): void;
  unpinAll(): void;
  reset(): void;
  shuffle(): void;
  pin(id: string, on: boolean): void;
  open(id: string, beside: boolean): void;
  tryStyle(id: NodeStyleId | null): void;
  pulse(): { data: Float32Array; at: number };
  asleep(): boolean;
  colors(): ThemeColors;
}

export interface GraphBench {
  readonly element: HTMLElement;
  sync(): void;
  setPhase(p: PhaseKind): void;
  setState(state: BenchStateKind, label: string): void;
  dispose(): void;
}

type KnobKey = keyof typeof KNOB_RANGES;
type ToggleKey = "collisions" | "pulse" | "grid" | "trail";
type SectionId = "forze" | "legami" | "moto" | "nodi" | "archi" | "scena" | "strumenti" | "motore";

interface KnobDef {
  readonly g: "physics" | "graphics";
  readonly label: Key;
  readonly tip?: Key;
  readonly step: number;
  readonly log?: boolean;
  readonly pow?: number;
  readonly flip?: boolean;
  readonly fmt?: (v: number) => string;
}

const fmtDec = (v: number, digits?: number): string =>
  new Intl.NumberFormat(resolvedLanguage(), digits !== undefined ? { minimumFractionDigits: digits, maximumFractionDigits: digits } : { maximumFractionDigits: 2 }).format(v);

const fmtInt = (v: number): string => new Intl.NumberFormat(resolvedLanguage(), { maximumFractionDigits: 0 }).format(v);
const pct = (v: number): string => `${Math.round(v * 100)}%`;
const times = (v: number): string => `×${fmtDec(Number(v.toFixed(2)))}`;
const pxs = (v: number): string => `${Math.round(v)} px/s`;

function word(thresholds: readonly number[], keys: readonly Key[]): (v: number) => string {
  return (v: number) => {
    for (let i = 0; i < thresholds.length; i++) {
      if (v < thresholds[i]!) return t(keys[i]!);
    }
    return t(keys[keys.length - 1]!);
  };
}

const MAINS: readonly (readonly [KnobKey, Key, Key])[] = [
  ["spread", "grafo.knob.spread.lo", "grafo.knob.spread.hi"],
  ["springStiffness", "grafo.knob.springStiffness.lo", "grafo.knob.springStiffness.hi"],
  ["temperature", "grafo.knob.temperature.lo", "grafo.knob.temperature.hi"],
  ["labelDensity", "grafo.knob.labelDensity.lo", "grafo.knob.labelDensity.hi"],
];

const KNOBS: Record<KnobKey, KnobDef> = {
  spread: {
    g: "physics",
    label: "grafo.knob.spread.label",
    tip: "grafo.knob.spread.tip",
    step: 0.01,
    fmt: word([0.68, 0.92, 1.12, 1.6], [
      "grafo.knob.spread.w0",
      "grafo.knob.spread.w1",
      "grafo.knob.spread.w2",
      "grafo.knob.spread.w3",
      "grafo.knob.spread.w4",
    ]),
  },
  springStiffness: {
    g: "physics",
    label: "grafo.knob.springStiffness.label",
    tip: "grafo.knob.springStiffness.tip",
    step: 0.01,
    log: true,
    fmt: word([0.008, 0.05, 0.22, 0.55], [
      "grafo.knob.springStiffness.w0",
      "grafo.knob.springStiffness.w1",
      "grafo.knob.springStiffness.w2",
      "grafo.knob.springStiffness.w3",
      "grafo.knob.springStiffness.w4",
    ]),
  },
  temperature: {
    g: "physics",
    label: "grafo.knob.temperature.label",
    tip: "grafo.knob.temperature.tip",
    step: 5,
    pow: 2,
    fmt: word([1, 40, 160, 420], [
      "grafo.knob.temperature.w0",
      "grafo.knob.temperature.w1",
      "grafo.knob.temperature.w2",
      "grafo.knob.temperature.w3",
      "grafo.knob.temperature.w4",
    ]),
  },
  labelDensity: {
    g: "graphics",
    label: "grafo.knob.labelDensity.label",
    step: 0.01,
    fmt: word([0.02, 0.3, 0.65, 0.9], [
      "grafo.knob.labelDensity.w0",
      "grafo.knob.labelDensity.w1",
      "grafo.knob.labelDensity.w2",
      "grafo.knob.labelDensity.w3",
      "grafo.knob.labelDensity.w4",
    ]),
  },
  repulsion: { g: "physics", label: "grafo.knob.repulsion.label", tip: "grafo.knob.repulsion.tip", step: 100, log: true },
  baseLength: { g: "physics", label: "grafo.knob.baseLength.label", step: 2, fmt: (v) => `${Math.round(v)} px` },
  gravity: { g: "physics", label: "grafo.knob.gravity.label", tip: "grafo.knob.gravity.tip", step: 0.002 },
  swirl: {
    g: "physics",
    label: "grafo.knob.swirl.label",
    tip: "grafo.knob.swirl.tip",
    step: 0.05,
    fmt: (v) =>
      v === 0
        ? t("grafo.knob.swirl.still")
        : t(v > 0 ? "grafo.knob.swirl.cw" : "grafo.knob.swirl.ccw", { v: fmtDec(Math.abs(Number(v.toFixed(2)))) }),
  },
  springDamping: { g: "physics", label: "grafo.knob.springDamping.label", tip: "grafo.knob.springDamping.tip", step: 0.01, fmt: pct },
  degreeWeight: { g: "physics", label: "grafo.knob.degreeWeight.label", tip: "grafo.knob.degreeWeight.tip", step: 0.05 },
  bounce: { g: "physics", label: "grafo.knob.bounce.label", tip: "grafo.knob.bounce.tip", step: 0.01, fmt: pct },
  friction: {
    g: "physics",
    label: "grafo.knob.friction.label",
    tip: "grafo.knob.friction.tip",
    step: 0.001,
    flip: true,
    fmt: word([0.9, 0.94, 0.97, 0.99], [
      "grafo.knob.friction.w0",
      "grafo.knob.friction.w1",
      "grafo.knob.friction.w2",
      "grafo.knob.friction.w3",
      "grafo.knob.friction.w4",
    ]),
  },
  maxSpeed: { g: "physics", label: "grafo.knob.maxSpeed.label", step: 100, fmt: pxs },
  cooling: {
    g: "physics",
    label: "grafo.knob.cooling.label",
    tip: "grafo.knob.cooling.tip",
    step: 0.001,
    fmt: (v) => t("grafo.knob.cooling.fmt", { s: fmtDec(Math.log(0.02) / Math.log(v) / 60, 1) }),
  },
  nodeSize: { g: "graphics", label: "grafo.knob.nodeSize.label", step: 0.05, fmt: times },
  sizeByDegree: {
    g: "graphics",
    label: "grafo.knob.sizeByDegree.label",
    tip: "grafo.knob.sizeByDegree.tip",
    step: 0.05,
    fmt: word([0.05, 0.8, 1.25], [
      "grafo.knob.sizeByDegree.w0",
      "grafo.knob.sizeByDegree.w1",
      "grafo.knob.sizeByDegree.w2",
      "grafo.knob.sizeByDegree.w3",
    ]),
  },
  wobble: { g: "graphics", label: "grafo.knob.wobble.label", tip: "grafo.knob.wobble.tip", step: 0.01, fmt: pct },
  edgeWidth: { g: "graphics", label: "grafo.knob.edgeWidth.label", step: 0.05, fmt: times },
  edgeOpacity: { g: "graphics", label: "grafo.knob.edgeOpacity.label", step: 0.01, fmt: pct },
  edgeCurvature: {
    g: "graphics",
    label: "grafo.knob.edgeCurvature.label",
    step: 0.01,
    fmt: word([0.03, 0.45, 0.8], [
      "grafo.knob.edgeCurvature.w0",
      "grafo.knob.edgeCurvature.w1",
      "grafo.knob.edgeCurvature.w2",
      "grafo.knob.edgeCurvature.w3",
    ]),
  },
  labelSize: { g: "graphics", label: "grafo.knob.labelSize.label", step: 0.01, fmt: times },
  jitter: { g: "physics", label: "grafo.knob.jitter.label", tip: "grafo.knob.jitter.tip", step: 0.01, fmt: pct },
  theta: { g: "physics", label: "grafo.knob.theta.label", tip: "grafo.knob.theta.tip", step: 0.01 },
};

const TOGS: Record<ToggleKey, { readonly g: "physics" | "graphics"; readonly label: Key; readonly line?: Key }> = {
  collisions: { g: "physics", label: "grafo.tog.collisions.label", line: "grafo.tog.collisions.line" },
  pulse: { g: "graphics", label: "grafo.tog.pulse.label" },
  grid: { g: "graphics", label: "grafo.tog.grid.label" },
  trail: { g: "graphics", label: "grafo.tog.trail.label" },
};

const ARROWS: readonly (readonly [GraphArrows, Key])[] = [
  ["never", "grafo.arrows.never"],
  ["hover", "grafo.arrows.hover"],
  ["always", "grafo.arrows.always"],
];

interface SectionDef {
  readonly id: SectionId;
  readonly label: Key;
  readonly knobs: readonly KnobKey[];
  readonly togs: readonly ToggleKey[];
}

const GSECS: readonly SectionDef[] = [
  { id: "forze", label: "grafo.bench.sec.forze", knobs: ["repulsion", "baseLength", "gravity", "swirl"], togs: [] },
  { id: "legami", label: "grafo.bench.sec.legami", knobs: ["springDamping", "degreeWeight", "bounce"], togs: ["collisions"] },
  { id: "moto", label: "grafo.bench.sec.moto", knobs: ["friction", "maxSpeed", "cooling"], togs: [] },
  { id: "nodi", label: "grafo.bench.sec.nodi", knobs: ["nodeSize", "sizeByDegree", "wobble"], togs: ["pulse"] },
  { id: "archi", label: "grafo.bench.sec.archi", knobs: ["edgeWidth", "edgeOpacity", "edgeCurvature"], togs: [] },
  { id: "scena", label: "grafo.bench.sec.scena", knobs: ["labelSize"], togs: ["grid", "trail"] },
  { id: "strumenti", label: "grafo.bench.sec.strumenti", knobs: [], togs: [] },
  { id: "motore", label: "grafo.bench.sec.motore", knobs: ["jitter", "theta"], togs: [] },
];

const LOADS: readonly (readonly [number, string | null])[] = [
  [0, null],
  [400, "400"],
  [2000, "2 000"],
  [6000, "6 000"],
  [20000, "20 000"],
];

const SPEEDS: readonly (readonly [number, string])[] = [
  [0.25, "¼×"],
  [1, "1×"],
  [2, "2×"],
];

const PHASE_ICON: Record<Exclude<PhaseKind, "">, readonly [string, Key]> = {
  solido: ["grafo-snow", "grafo.phase.solido"],
  liquido: ["grafo-drop", "grafo.phase.liquido"],
  gas: ["cloud", "grafo.phase.gas"],
};

const PRESET_NAME: Record<PresetId, Key> = {
  lettura: "grafo.preset.lettura.name",
  organico: "grafo.preset.organico.name",
  compatto: "grafo.preset.compatto.name",
  densa: "grafo.preset.densa.name",
  arioso: "grafo.preset.arioso.name",
  elastico: "grafo.preset.elastico.name",
};

const PRESET_LINE: Record<PresetId, Key> = {
  lettura: "grafo.preset.lettura.line",
  organico: "grafo.preset.organico.line",
  compatto: "grafo.preset.compatto.line",
  densa: "grafo.preset.densa.line",
  arioso: "grafo.preset.arioso.line",
  elastico: "grafo.preset.elastico.line",
};

const STYLE_NAME: Record<NodeStyleId, Key> = {
  cerchi: "grafo.style.cerchi.name",
  sfumato: "grafo.style.sfumato.name",
  anelli: "grafo.style.anelli.name",
};

const STYLE_LINE: Record<NodeStyleId, Key> = {
  cerchi: "grafo.style.cerchi.line",
  sfumato: "grafo.style.sfumato.line",
  anelli: "grafo.style.anelli.line",
};

const TOOL_NAME: Record<ToolId, Key> = {
  hand: "grafo.tool.hand.name",
  magnet: "grafo.tool.magnet.name",
  blow: "grafo.tool.blow.name",
  stir: "grafo.tool.stir.name",
  heat: "grafo.tool.heat.name",
  ice: "grafo.tool.ice.name",
  wave: "grafo.tool.wave.name",
};

const TOOL_TIP: Record<ToolId, Key> = {
  hand: "grafo.tool.hand.tip",
  magnet: "grafo.tool.magnet.tip",
  blow: "grafo.tool.blow.tip",
  stir: "grafo.tool.stir.tip",
  heat: "grafo.tool.heat.tip",
  ice: "grafo.tool.ice.tip",
  wave: "grafo.tool.wave.tip",
};

interface MiniSim {
  w: World;
  P: PhysicsConfig;
  X: Graphics;
  next: number;
  still: boolean;
  cx: number | undefined;
  cy: number | undefined;
}

const MINI_PTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [110, -40],
  [-100, -60],
  [-70, 90],
  [80, 100],
  [200, -90],
  [230, 30],
  [300, -120],
  [-170, -10],
];
const MINI_EDGES: readonly (readonly [number, number])[] = [
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [1, 5],
  [5, 6],
  [5, 7],
  [2, 8],
];

function createMiniWorld(k: PresetId): MiniSim {
  const w = worldMake(MINI_PTS.length, MINI_EDGES.length);
  const P = PRESETS[k]();
  const X = lookOf(k);
  MINI_EDGES.forEach(([a, b], e) => {
    w.ea[e] = a;
    w.eb[e] = b;
  });
  worldPrep(w, P);
  MINI_PTS.forEach(([x, y], i) => {
    w.x[i] = x;
    w.y[i] = y;
    w.r[i] = baseR("note", w.deg[i]!, X.sizeByDegree);
  });
  worldPrep(w, P);
  worldSettle(w, P, 240, 30);
  return { w, P, X, next: 0, still: true, cx: undefined, cy: undefined };
}

function makeIcon(name: string, size?: number): SVGElement | null {
  const svg = iconEl(name);
  if (!svg) return null;
  svg.classList.add("ico");
  if (size !== undefined) {
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
  }
  return svg;
}

function secKeys(s: SectionDef): readonly string[] {
  return [...s.knobs, ...s.togs, ...(s.id === "archi" ? ["arrows"] : [])];
}

function changedKeys(conf: GraphConf, keys?: readonly string[]): string[] {
  const bp = PRESETS[conf.base]();
  const bg = lookOf(conf.base);
  const out: string[] = [];
  for (const [k, v] of Object.entries(conf.physics)) {
    if (bp[k as keyof PhysicsConfig] !== v) out.push(k);
  }
  for (const [k, v] of Object.entries(conf.graphics)) {
    if (bg[k as keyof Graphics] !== v) out.push(k);
  }
  return keys ? out.filter((k) => keys.includes(k)) : out;
}

function defaultNodeDetail(node: NodeMeta, pinned: boolean): string {
  const base =
    node.kind === "note"
      ? plural(node.deg, "grafo.say.links.one", "grafo.say.links.other")
      : node.kind === "tag"
        ? t("grafo.say.tag")
        : node.kind === "file"
          ? t("grafo.say.file")
          : t("grafo.say.ghost");
  return pinned ? `${base} · ${t("grafo.say.pinned")}` : base;
}

let switchSerial = 0;

export function createGraphBench(host: BenchHost, lifetime: Lifetime): GraphBench {
  const ownLife = new Lifetime();
  lifetime.add(() => ownLife.close());
  ownLife.add(useGrafoIcons());

  const doc = document;
  const bench = doc.createElement("aside");
  bench.className = "gbench";
  bench.setAttribute("aria-label", t("grafo.bench.label"));

  let advOpen = false;
  const openSecs: Partial<Record<SectionId, boolean>> = {};
  let phase: PhaseKind = "";
  let stateKind: "" | BenchStateKind = "";
  let stateLabel = "";
  let lastCardSig = "";
  let disposed = false;
  let rafId = 0;
  let tryStyleActive: NodeStyleId | null = null;
  const minis: Partial<Record<PresetId, MiniSim>> = {};

  let renderLife: Lifetime | null = null;
  let arrowsSegm: SegmHandle | null = null;
  let loadsSegm: SegmHandle | null = null;
  let speedsSegm: SegmHandle | null = null;
  let putKnob: ((key: string, value: number) => void) | null = null;

  const knobSpec = (key: string): KnobSpec | undefined => {
    if (!(key in KNOBS)) return undefined;
    const k = key as KnobKey;
    const def = KNOBS[k];
    const [min, max] = KNOB_RANGES[k];
    const conf = host.conf();
    const current = (def.g === "physics" ? conf.physics : conf.graphics)[k as never] as number;
    const base = (def.g === "physics" ? PRESETS[conf.base]() : lookOf(conf.base))[k as never] as number;
    return {
      k,
      label: t(def.label),
      min,
      max,
      step: def.step,
      v: def.log ? Math.max(min, current) : current,
      def: def.log ? Math.max(min, base) : base,
      log: def.log,
      pow: def.pow,
      flip: def.flip,
      fmt: def.fmt,
      tip: def.tip ? t(def.tip) : undefined,
    };
  };

  const applyKnob = (key: string, value: number, preview: boolean): void => {
    if (!(key in KNOBS)) return;
    const k = key as KnobKey;
    const def = KNOBS[k];
    const conf = host.conf();
    const physics = def.g === "physics" ? { ...conf.physics, [k]: value } : { ...conf.physics };
    const graphics = def.g === "graphics" ? { ...conf.graphics, [k]: value } : { ...conf.graphics };
    const next: GraphConf = {
      ...conf,
      physics,
      graphics,
      preset: changedKeys({ ...conf, physics, graphics }).length > 0 ? "custom" : conf.base,
    };
    host.setConf(next, preview ? { preview: true } : undefined);
    sync();
  };

  const setPreset = (name: PresetId): void => {
    const conf = host.conf();
    const next: GraphConf = {
      ...conf,
      physics: PRESETS[name](),
      graphics: lookOf(name),
      preset: name,
      base: name,
    };
    host.setConf(next);
    syncKnobs();
    sync();
  };

  const secSays = (id: SectionId): string => {
    const conf = host.conf();
    const P = conf.physics;
    const X = conf.graphics;
    if (id === "forze") {
      return t(P.repulsion < 2500 ? "grafo.bench.say.forze.tight" : P.repulsion < 6000 ? "grafo.bench.say.forze.balanced" : "grafo.bench.say.forze.wide");
    }
    if (id === "legami") {
      return t(P.springDamping > 0.5 ? "grafo.bench.say.legami.firm" : P.springDamping < 0.1 ? "grafo.bench.say.legami.elastic" : "grafo.bench.say.legami.soft");
    }
    if (id === "moto") return KNOBS.friction.fmt!(P.friction);
    if (id === "nodi") return t(STYLE_NAME[conf.nodeStyle]);
    if (id === "archi") {
      const arrowKey = ARROWS.find(([v]) => v === X.arrows)?.[1] ?? "grafo.arrows.hover";
      return t("grafo.bench.say.archi", {
        curve: KNOBS.edgeCurvature.fmt!(X.edgeCurvature),
        arrows: t(arrowKey).toLowerCase(),
      });
    }
    if (id === "scena") {
      const parts = [X.grid ? t("grafo.bench.say.scena.grid") : "", X.trail ? t("grafo.bench.say.scena.trail") : ""].filter(Boolean);
      return parts.join(" · ") || t("grafo.bench.say.scena.clean");
    }
    if (id === "strumenti") return t(TOOL_NAME[host.tool()]);
    if (id === "motore") {
      const n = host.load();
      return n ? t("grafo.bench.say.motore.load", { n: fmtInt(n) }) : t("grafo.bench.say.motore.vault");
    }
    return "";
  };

  const buildNodeCard = (node: NodeMeta, pinned: boolean, detail: string): HTMLElement => {
    const card = doc.createElement("div");
    card.className = "gcard";

    const head = doc.createElement("div");
    head.className = "gcard-t";
    const ico = makeIcon(node.kind === "note" ? "grafo-note" : node.kind === "tag" ? "tag" : "grafo-folder");
    if (ico) head.append(ico);
    const title = doc.createElement("b");
    title.textContent = node.t || t("grafo.say.fake");
    head.append(title);

    const small = doc.createElement("small");
    small.textContent = detail;

    const acts = doc.createElement("div");
    acts.className = "gcard-a";

    const pinBtn = doc.createElement("button");
    pinBtn.type = "button";
    pinBtn.className = "gbtn";
    pinBtn.dataset.gact = "pin";
    pinBtn.setAttribute("aria-pressed", String(pinned));
    const pinIco = makeIcon("pin");
    if (pinIco) pinBtn.append(pinIco);
    pinBtn.append(doc.createTextNode(t(pinned ? "grafo.bench.card.unpin" : "grafo.bench.card.pin")));
    acts.append(pinBtn);

    if (node.kind === "note" && !node.fake) {
      const openBtn = doc.createElement("button");
      openBtn.type = "button";
      openBtn.className = "gbtn";
      openBtn.dataset.gact = "open";
      openBtn.textContent = t("grafo.bench.card.open");

      const besideBtn = doc.createElement("button");
      besideBtn.type = "button";
      besideBtn.className = "gbtn";
      besideBtn.dataset.gact = "beside";
      besideBtn.textContent = t("grafo.bench.card.beside");

      acts.append(openBtn, besideBtn);
    }

    card.append(head, small, acts);
    return card;
  };

  const buildMainKnob = (k: KnobKey, lo: Key, hi: Key, subLife: Lifetime): HTMLLabelElement => {
    const spec = knobSpec(k)!;
    const label = createKnobElement(doc, spec, subLife);
    label.classList.add("big");
    if (k === "temperature") {
      const name = label.querySelector(".knob-n");
      const ph = doc.createElement("i");
      ph.className = "phase";
      ph.dataset.phase = "";
      ph.hidden = true;
      // La didascalia nasce qui, con la vita della plancia: `setTooltip` poi
      // ne cambia solo il testo, e alla chiusura non restano ascoltatori.
      subLife.add(attachTooltip(ph, ""));
      name?.append(ph);
    }
    const ends = doc.createElement("span");
    ends.className = "knob-ends";
    ends.setAttribute("aria-hidden", "true");
    const sLo = doc.createElement("span");
    sLo.textContent = t(lo);
    const sHi = doc.createElement("span");
    sHi.textContent = t(hi);
    ends.append(sLo, sHi);
    label.append(ends);
    return label;
  };

  const buildToggle = (k: ToggleKey): HTMLLabelElement => {
    const def = TOGS[k];
    const conf = host.conf();
    const checked = Boolean((def.g === "physics" ? conf.physics : conf.graphics)[k as never]);
    const label = doc.createElement("label");
    const id = `grafo-tog-${k}-${++switchSerial}`;
    label.htmlFor = id;

    const textWrap = doc.createElement("span");
    const name = doc.createElement("span");
    name.textContent = t(def.label);
    textWrap.append(name);
    if (def.line) {
      const line = doc.createElement("small");
      line.textContent = t(def.line);
      textWrap.append(line);
    }

    const input = switchInput(id, checked);
    input.dataset.tog = k;
    label.append(textWrap, input);
    return label;
  };

  const buildStylePick = (subLife: Lifetime): HTMLElement => {
    const wrap = doc.createElement("div");
    wrap.className = "styles";
    wrap.setAttribute("role", "radiogroup");
    wrap.setAttribute("aria-label", t("grafo.style.label"));
    const cur = host.conf().nodeStyle;
    for (const k of STYLE_KEYS) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "radio");
      btn.className = "style-c";
      btn.dataset.style = k;
      btn.setAttribute("aria-checked", String(cur === k));
      subLife.add(attachTooltip(btn, `${t(STYLE_NAME[k])}: ${t(STYLE_LINE[k])}`));

      const cv = doc.createElement("canvas");
      cv.dataset.mini = k;
      cv.setAttribute("aria-hidden", "true");
      const b = doc.createElement("b");
      b.textContent = t(STYLE_NAME[k]);
      btn.append(cv, b);
      wrap.append(btn);
    }
    return wrap;
  };

  const buildSection = (s: SectionDef, subLife: Lifetime): HTMLElement => {
    const open = Boolean(openSecs[s.id]);
    const sec = doc.createElement("section");
    sec.className = "gsec";
    sec.dataset.gsec = s.id;
    sec.toggleAttribute("data-open", open);

    const head = doc.createElement("button");
    head.type = "button";
    head.className = "gsec-h";
    head.setAttribute("aria-expanded", String(open));
    const title = doc.createElement("span");
    title.textContent = t(s.label);
    const dot = doc.createElement("i");
    dot.className = "gdot";
    dot.hidden = true;
    const em = doc.createElement("em");
    const twist = doc.createElement("i");
    twist.className = "twist";
    twist.setAttribute("aria-hidden", "true");
    head.append(title, dot, em, twist);
    sec.append(head);

    if (open) {
      const body = doc.createElement("div");
      body.className = "gsec-b";

      if (s.id === "nodi") {
        const sub = doc.createElement("div");
        sub.className = "gsub";
        sub.textContent = t("grafo.bench.sub.style");
        body.append(sub, buildStylePick(subLife));
      }

      for (const k of s.knobs) {
        const spec = knobSpec(k);
        if (spec) body.append(createKnobElement(doc, spec, subLife));
      }

      if (s.id === "archi") {
        const sub = doc.createElement("div");
        sub.className = "gsub pad";
        sub.textContent = t("grafo.bench.sub.arrows");
        arrowsSegm = createSegm({
          label: t("grafo.bench.sub.arrows"),
          choices: ARROWS.map(([value, key]) => ({ value, label: t(key) })),
          value: host.conf().graphics.arrows,
          onChange: (value) => {
            const conf = host.conf();
            const graphics: Graphics = { ...conf.graphics, arrows: value as GraphArrows };
            const next: GraphConf = {
              ...conf,
              graphics,
              preset: changedKeys({ ...conf, graphics }).length > 0 ? "custom" : conf.base,
            };
            host.setConf(next);
            sync();
          },
          lifetime: subLife,
        });
        arrowsSegm.element.classList.add("wide3");
        arrowsSegm.element.dataset.arrows = "";
        body.append(sub, arrowsSegm.element);
      }

      if (s.togs.length > 0) {
        const togsWrap = doc.createElement("div");
        togsWrap.className = "togs";
        for (const k of s.togs) togsWrap.append(buildToggle(k));
        body.append(togsWrap);
      }

      if (s.id === "strumenti") {
        const tools = doc.createElement("div");
        tools.className = "tools";
        tools.setAttribute("role", "radiogroup");
        tools.setAttribute("aria-label", t("grafo.tool.label"));
        for (const id of TOOL_IDS) {
          const btn = doc.createElement("button");
          btn.type = "button";
          btn.setAttribute("role", "radio");
          btn.className = "tool-c";
          btn.dataset.tool = id;
          btn.setAttribute("aria-checked", String(host.tool() === id));
          subLife.add(attachTooltip(btn, t(TOOL_TIP[id])));
          const ico = makeIcon(TOOL_ICON[id]);
          if (ico) btn.append(ico);
          const b = doc.createElement("b");
          b.textContent = t(TOOL_NAME[id]);
          btn.append(b);
          tools.append(btn);
        }
        const say = doc.createElement("p");
        say.className = "gsay";
        say.dataset.toolsay = "";
        body.append(tools, say);
      }

      if (s.id === "motore") {
        const sub = doc.createElement("div");
        sub.className = "gsub pad";
        sub.textContent = t("grafo.bench.sub.load");
        const say = doc.createElement("p");
        say.className = "gsay";
        say.textContent = t("grafo.bench.load_help");
        loadsSegm = createSegm({
          label: t("grafo.bench.sub.load"),
          choices: LOADS.map(([v, label]) => ({
            value: String(v),
            label: label ?? t("grafo.load.vault"),
          })),
          value: String(host.load()),
          onChange: (value) => {
            host.setLoad(Number(value));
            sync();
          },
          lifetime: subLife,
        });
        loadsSegm.element.classList.add("loads");
        loadsSegm.element.dataset.loads = "";
        body.append(sub, say, loadsSegm.element);
      }

      sec.append(body);
    }

    return sec;
  };

  let rovingPresets: RovingToolbar | null = null;
  let rovingStyles: RovingToolbar | null = null;
  let rovingTools: RovingToolbar | null = null;

  const paintStyles = (): void => {
    const C = host.colors();
    bench.querySelectorAll<HTMLCanvasElement>("canvas[data-mini]").forEach((cv) => {
      const key = cv.dataset.mini as NodeStyleId | undefined;
      if (key) paintMini(cv, key, C);
    });
  };

  const paintSimFrame = (now: number, still: boolean): void => {
    const C = host.colors();
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    bench.querySelectorAll<HTMLCanvasElement>("canvas[data-sim]").forEach((cv) => {
      const k = cv.dataset.sim as PresetId | undefined;
      if (!k) return;
      const sim = (minis[k] ??= createMiniWorld(k));
      const W = cv.clientWidth;
      const H = cv.clientHeight;
      if (!W || !H) return;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
      }
      const { w, P, X } = sim;
      if (!still && now > sim.next) {
        sim.next = now + 2600 + (seedOf(k) % 900);
        const idx = 1 + (Math.floor(now / 1000) % 4);
        w.vx[idx] = (w.vx[idx] ?? 0) + 900;
        w.vy[idx] = (w.vy[idx] ?? 0) - 500;
        worldWake(w, 0.6);
        sim.still = false;
      }
      if (!still && !sim.still) {
        if (w.land > 0 || worldCanRest(w, P)) {
          if (worldLand(w)) sim.still = true;
        } else {
          worldStep(w, P);
        }
      }
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (let i = 0; i < w.n; i++) {
        x0 = Math.min(x0, w.x[i]!);
        x1 = Math.max(x1, w.x[i]!);
        y0 = Math.min(y0, w.y[i]!);
        y1 = Math.max(y1, w.y[i]!);
      }
      sim.cx = sim.cx === undefined ? (x0 + x1) / 2 : sim.cx + ((x0 + x1) / 2 - sim.cx) * 0.08;
      sim.cy = sim.cy === undefined ? (y0 + y1) / 2 : sim.cy + ((y0 + y1) / 2 - sim.cy) * 0.08;
      const c = cv.getContext("2d");
      if (!c) return;
      const s = 0.105;
      const X_ = (i: number) => W / 2 + (w.x[i]! - sim.cx!) * s;
      const Y_ = (i: number) => H / 2 + (w.y[i]! - sim.cy!) * s;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, W, H);
      c.strokeStyle = C.edge;
      c.lineWidth = Math.max(0.75, X.edgeWidth);
      c.globalAlpha = Math.min(1, X.edgeOpacity + 0.2);
      c.lineCap = "round";
      c.beginPath();
      for (let e = 0; e < w.m; e++) {
        const ax = X_(w.ea[e]!);
        const ay = Y_(w.ea[e]!);
        const bx = X_(w.eb[e]!);
        const by = Y_(w.eb[e]!);
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const bend = len * 0.12 * X.edgeCurvature;
        c.moveTo(ax, ay);
        c.quadraticCurveTo(
          (ax + bx) / 2 - ((by - ay) / len) * bend,
          (ay + by) / 2 + ((bx - ax) / len) * bend,
          bx,
          by,
        );
      }
      c.stroke();
      c.globalAlpha = 1;
      for (let i = 0; i < w.n; i++) {
        c.beginPath();
        c.arc(X_(i), Y_(i), Math.max(1.6, w.r[i]! * 0.34 * X.nodeSize), 0, TAU);
        c.fillStyle = i ? C.g[(i + 1) % 6]! : C.accent;
        c.fill();
      }
    });

    const pc = bench.querySelector<HTMLCanvasElement>(".gpulse");
    if (pc) {
      const PW = pc.clientWidth;
      const PH = pc.clientHeight;
      if (PW && PH) {
        if (pc.width !== Math.round(PW * dpr) || pc.height !== Math.round(PH * dpr)) {
          pc.width = Math.round(PW * dpr);
          pc.height = Math.round(PH * dpr);
        }
        const c = pc.getContext("2d");
        if (c) {
          const { data, at } = host.pulse();
          const L = data.length;
          c.setTransform(dpr, 0, 0, dpr, 0, 0);
          c.clearRect(0, 0, PW, PH);
          c.lineWidth = 1.5;
          c.lineJoin = "round";
          c.lineCap = "round";
          c.strokeStyle = host.asleep() ? C.line : C.accent;
          c.beginPath();
          for (let q = 0; q < L; q++) {
            const v = data[(at + q) % L] ?? 0;
            const x = L > 1 ? 1 + ((PW - 2) * q) / (L - 1) : 1;
            const y = PH - 2.5 - (PH - 5) * v;
            if (q) c.lineTo(x, y);
            else c.moveTo(x, y);
          }
          c.stroke();
        }
      }
    }
  };

  const stopLoop = (): void => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const startLoop = (): void => {
    if (disposed || bench.hidden || isReduced() || rafId) return;
    const tick = (now: number) => {
      rafId = 0;
      if (disposed || bench.hidden || !bench.isConnected) return;
      const still = isReduced();
      paintSimFrame(now, still);
      if (!still) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  };

  const applyPhase = (p: PhaseKind, animateIn: boolean): void => {
    phase = p;
    const el = bench.querySelector<HTMLElement>("[data-phase]");
    if (!el) return;
    if (!p) {
      el.hidden = true;
      el.dataset.phase = "";
      el.replaceChildren();
      return;
    }
    const [icoName, tipKey] = PHASE_ICON[p];
    el.hidden = false;
    el.dataset.phase = p;
    el.replaceChildren();
    const svg = makeIcon(icoName, 14);
    if (svg) el.append(svg);
    setTooltip(el, t(tipKey));
    if (animateIn && !isReduced()) {
      animate(el, {
        from: { opacity: 0, scale: 0.6 },
        duration: 260,
        easing: "cubic-bezier(0.3, 1.4, 0.5, 1)",
      });
    }
  };

  const syncKnobs = (): void => {
    if (putKnob) {
      for (const k of Object.keys(KNOBS)) {
        const spec = knobSpec(k);
        if (spec) putKnob(k, spec.v);
      }
    }
    arrowsSegm?.set(host.conf().graphics.arrows, false);
    speedsSegm?.set(String(host.speed()), false);
    loadsSegm?.set(String(host.load()), false);
  };

  const sync = (): void => {
    if (disposed || !bench.firstChild) return;
    const conf = host.conf();
    const moved = changedKeys(conf);

    bench.querySelectorAll<HTMLElement>(".gsec").forEach((secEl) => {
      const id = secEl.dataset.gsec as SectionId | undefined;
      if (!id) return;
      const def = GSECS.find((s) => s.id === id);
      const em = secEl.querySelector<HTMLElement>("em");
      const dot = secEl.querySelector<HTMLElement>(".gdot");
      if (em) em.textContent = secSays(id);
      if (dot && def) dot.hidden = changedKeys(conf, secKeys(def)).length === 0;
    });

    bench.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((btn) => {
      const p = btn.dataset.preset as PresetId;
      const isBase = conf.base === p;
      const checked = conf.preset === "custom" ? false : isBase;
      btn.setAttribute("aria-checked", String(isBase || checked));
      btn.toggleAttribute("data-moved", isBase && (moved.length > 0 || conf.preset === "custom"));
    });

    const curTool = host.tool();
    bench.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((btn) => {
      btn.setAttribute("aria-checked", String(curTool === btn.dataset.tool));
    });

    bench.querySelectorAll<HTMLButtonElement>("[data-style]").forEach((btn) => {
      btn.setAttribute("aria-checked", String(conf.nodeStyle === btn.dataset.style));
    });

    bench.querySelectorAll<HTMLInputElement>("input[data-tog]").forEach((input) => {
      const k = input.dataset.tog as ToggleKey | undefined;
      if (!k) return;
      const def = TOGS[k];
      input.checked = Boolean((def.g === "physics" ? conf.physics : conf.graphics)[k as never]);
    });

    const toolSay = bench.querySelector<HTMLElement>("[data-toolsay]");
    if (toolSay) {
      toolSay.textContent =
        curTool === "hand"
          ? t("grafo.bench.tool.hand_say")
          : t("grafo.bench.tool.other_say", { desc: t(TOOL_TIP[curTool]) });
    }

    const customNote = bench.querySelector<HTMLElement>("[data-custom]");
    if (customNote) {
      const count = moved.length;
      customNote.hidden = count === 0;
      const span = customNote.querySelector("span");
      const btn = customNote.querySelector("button");
      if (span) {
        span.textContent = plural(count, "grafo.bench.custom.one", "grafo.bench.custom.other", {
          name: t(PRESET_NAME[conf.base]),
        });
      }
      if (btn) btn.textContent = t("grafo.bench.back_to_preset");
    }

    const resetBtn = bench.querySelector<HTMLButtonElement>("[data-reset]");
    if (resetBtn) resetBtn.disabled = moved.length === 0;

    const paused = host.paused();
    const pauseBtn = bench.querySelector<HTMLButtonElement>('[data-gact="pause"]');
    if (pauseBtn) {
      pauseBtn.replaceChildren();
      const ico = makeIcon(paused ? "grafo-play" : "grafo-pause");
      if (ico) pauseBtn.append(ico);
      pauseBtn.setAttribute("aria-pressed", String(paused));
      pauseBtn.setAttribute("aria-label", t(paused ? "grafo.bench.resume" : "grafo.bench.pause"));
      setTooltip(pauseBtn, t(paused ? "grafo.bench.resume" : "grafo.bench.pause.tip"));
    }

    const stepBtn = bench.querySelector<HTMLButtonElement>('[data-gact="step"]');
    if (stepBtn) stepBtn.disabled = !paused;

    const pinCount = host.pinnedCount();
    const unpinBtn = bench.querySelector<HTMLButtonElement>('[data-gact="unpin"]');
    if (unpinBtn) {
      const badge = unpinBtn.querySelector<HTMLElement>(".unpin-n");
      if (badge) badge.textContent = pinCount > 0 ? String(pinCount) : "";
      unpinBtn.disabled = pinCount === 0;
      setTooltip(
        unpinBtn,
        pinCount === 0
          ? t("grafo.bench.unpin.tip.zero")
          : plural(pinCount, "grafo.bench.unpin.tip.one", "grafo.bench.unpin.tip.other"),
      );
    }

    const nodeHost = bench.querySelector<HTMLElement>(".gb-node");
    if (nodeHost) {
      const node = host.selected();
      if (!node) {
        if (lastCardSig !== "") {
          lastCardSig = "";
          nodeHost.replaceChildren();
        }
      } else {
        const pinned = host.isPinned ? host.isPinned(node.id) : false;
        const detail = host.nodeDetail ? host.nodeDetail(node) : defaultNodeDetail(node, pinned);
        const sig = `${node.id}|${node.t}|${node.kind}|${pinned ? 1 : 0}|${detail}`;
        if (sig !== lastCardSig) {
          const had = lastCardSig !== "";
          lastCardSig = sig;
          const card = buildNodeCard(node, pinned, detail);
          nodeHost.replaceChildren(card);
          if (!had) enter(card, { from: { y: -6, opacity: 0 } });
        }
      }
    }

    const deckState = bench.querySelector<HTMLElement>(".deck-state");
    if (deckState && stateLabel) {
      deckState.dataset.state = stateKind;
      if (stateKind === "moto") deckState.setAttribute("aria-busy", "true");
      else deckState.removeAttribute("aria-busy");
      const em = deckState.querySelector("em");
      if (em && em.textContent !== stateLabel) em.textContent = stateLabel;
    }

    paintStyles();
    if (isReduced()) paintSimFrame(performance.now(), true);
    else startLoop();
  };

  const render = (): void => {
    const prevScroll = bench.querySelector<HTMLElement>(".gb-scroll")?.scrollTop ?? 0;
    renderLife?.close();
    const subLife = new Lifetime();
    renderLife = subLife;
    arrowsSegm = null;
    loadsSegm = null;
    speedsSegm = null;
    lastCardSig = "";

    bench.replaceChildren();

    const scroll = doc.createElement("div");
    scroll.className = "gb-scroll";

    const header = doc.createElement("header");
    header.className = "deck-h";
    const hTitle = doc.createElement("b");
    hTitle.textContent = t("grafo.bench.title");
    const deckState = doc.createElement("span");
    deckState.className = "deck-state";
    deckState.dataset.state = stateKind;
    if (stateKind === "moto") deckState.setAttribute("aria-busy", "true");
    const dot = doc.createElement("i");
    const em = doc.createElement("em");
    em.textContent = stateLabel;
    deckState.append(dot, em);
    header.append(hTitle, deckState);

    const nodeHost = doc.createElement("div");
    nodeHost.className = "gb-node";

    const presetLabel = doc.createElement("div");
    presetLabel.className = "deck-l";
    presetLabel.textContent = t("grafo.bench.presets");

    const pers = doc.createElement("div");
    pers.className = "pers";
    pers.setAttribute("role", "radiogroup");
    pers.setAttribute("aria-label", t("grafo.bench.presets"));
    for (const k of PRESET_IDS) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "radio");
      btn.className = "pers-c";
      btn.dataset.preset = k;
      btn.setAttribute("aria-checked", "false");
      subLife.add(attachTooltip(btn, t(PRESET_LINE[k])));
      const cv = doc.createElement("canvas");
      cv.dataset.sim = k;
      cv.setAttribute("aria-hidden", "true");
      const b = doc.createElement("b");
      b.textContent = t(PRESET_NAME[k]);
      btn.append(cv, b);
      pers.append(btn);
    }

    const customNote = doc.createElement("p");
    customNote.className = "gnote";
    customNote.dataset.custom = "";
    customNote.hidden = true;
    const customSpan = doc.createElement("span");
    const customBtn = doc.createElement("button");
    customBtn.type = "button";
    customBtn.dataset.gact = "reset";
    customNote.append(customSpan, doc.createTextNode(" "), customBtn);

    const mains = doc.createElement("div");
    mains.className = "mains";
    for (const [k, lo, hi] of MAINS) mains.append(buildMainKnob(k, lo, hi, subLife));

    const adv = doc.createElement("div");
    adv.className = "adv";
    adv.toggleAttribute("data-open", advOpen);
    const advH = doc.createElement("div");
    advH.className = "adv-h";
    const advT = doc.createElement("button");
    advT.type = "button";
    advT.className = "adv-t";
    advT.dataset.gact = "adv";
    advT.setAttribute("aria-expanded", String(advOpen));
    const advTwist = doc.createElement("i");
    advTwist.className = "twist";
    advTwist.setAttribute("aria-hidden", "true");
    const advSpan = doc.createElement("span");
    advSpan.textContent = t("grafo.bench.advanced");
    advT.append(advTwist, advSpan);

    const resetBtn = doc.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "gbtn";
    resetBtn.dataset.gact = "reset";
    resetBtn.dataset.reset = "";
    const resetIco = makeIcon("grafo-restore", 14);
    if (resetIco) resetBtn.append(resetIco);
    resetBtn.append(doc.createTextNode(t("grafo.bench.reset")));
    advH.append(advT, resetBtn);
    adv.append(advH);

    if (advOpen) {
      const advB = doc.createElement("div");
      advB.className = "adv-b";
      for (const s of GSECS) advB.append(buildSection(s, subLife));
      adv.append(advB);
    }

    scroll.append(header, nodeHost, presetLabel, pers, customNote, mains, adv);

    const timeRow = doc.createElement("div");
    timeRow.className = "gb-time";

    const pauseBtn = doc.createElement("button");
    pauseBtn.type = "button";
    pauseBtn.className = "gbtn icon";
    pauseBtn.dataset.gact = "pause";
    pauseBtn.setAttribute("aria-pressed", "false");
    subLife.add(attachTooltip(pauseBtn, t("grafo.bench.pause.tip")));

    const stepBtn = doc.createElement("button");
    stepBtn.type = "button";
    stepBtn.className = "gbtn icon";
    stepBtn.dataset.gact = "step";
    stepBtn.setAttribute("aria-label", t("grafo.bench.step"));
    subLife.add(attachTooltip(stepBtn, t("grafo.bench.step.tip")));
    const stepIco = makeIcon("grafo-step");
    if (stepIco) stepBtn.append(stepIco);

    const pulseCv = doc.createElement("canvas");
    pulseCv.className = "gpulse";
    pulseCv.setAttribute("aria-hidden", "true");

    speedsSegm = createSegm({
      label: t("grafo.bench.speed"),
      choices: SPEEDS.map(([v, label]) => ({ value: String(v), label })),
      value: String(host.speed()),
      onChange: (value) => host.setSpeed(Number(value)),
      lifetime: subLife,
    });
    speedsSegm.element.dataset.speeds = "";

    timeRow.append(pauseBtn, stepBtn, pulseCv, speedsSegm.element);

    const foot = doc.createElement("div");
    foot.className = "gb-foot";

    const warmBtn = doc.createElement("button");
    warmBtn.type = "button";
    warmBtn.className = "gbtn";
    warmBtn.dataset.gact = "warm";
    subLife.add(attachTooltip(warmBtn, t("grafo.bench.warm.tip")));
    const warmIco = makeIcon("grafo-heat");
    if (warmIco) warmBtn.append(warmIco);
    warmBtn.append(doc.createTextNode(t("grafo.bench.warm")));

    const unpinBtn = doc.createElement("button");
    unpinBtn.type = "button";
    unpinBtn.className = "gbtn";
    unpinBtn.dataset.gact = "unpin";
    subLife.add(attachTooltip(unpinBtn, t("grafo.bench.unpin.tip.zero")));
    const unpinIco = makeIcon("pin");
    if (unpinIco) unpinBtn.append(unpinIco);
    unpinBtn.append(doc.createTextNode(t("grafo.bench.unpin")));
    const unpinN = doc.createElement("span");
    unpinN.className = "unpin-n";
    unpinBtn.append(unpinN);

    const grow = doc.createElement("span");
    grow.className = "grow";

    const shuffleBtn = doc.createElement("button");
    shuffleBtn.type = "button";
    shuffleBtn.className = "gbtn";
    shuffleBtn.dataset.gact = "shuffle";
    subLife.add(attachTooltip(shuffleBtn, t("grafo.bench.shuffle.tip")));
    const shuffleIco = makeIcon("grafo-restore");
    if (shuffleIco) shuffleBtn.append(shuffleIco);
    shuffleBtn.append(doc.createTextNode(t("grafo.bench.shuffle")));

    foot.append(warmBtn, unpinBtn, grow, shuffleBtn);
    bench.append(scroll, timeRow, foot);
    scroll.scrollTop = prevScroll;

    sync();
    applyPhase(phase, false);
    rovingPresets?.refresh(bench.querySelector<HTMLElement>('.pers-c[aria-checked="true"]'));
    rovingStyles?.refresh(bench.querySelector<HTMLElement>('.style-c[aria-checked="true"]'));
    rovingTools?.refresh(bench.querySelector<HTMLElement>('.tool-c[aria-checked="true"]'));
  };

  putKnob = wireKnobs(
    bench,
    knobSpec,
    (k, v) => applyKnob(k, v, true),
    ownLife,
    (k, v) => applyKnob(k, v, false),
  );

  ownLife.listen(bench, "change", (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLInputElement)) return;
    const k = target.dataset.tog as ToggleKey | undefined;
    if (!k) return;
    const def = TOGS[k];
    const conf = host.conf();
    const physics = def.g === "physics" ? { ...conf.physics, [k]: target.checked } : { ...conf.physics };
    const graphics = def.g === "graphics" ? { ...conf.graphics, [k]: target.checked } : { ...conf.graphics };
    const next: GraphConf = {
      ...conf,
      physics,
      graphics,
      preset: changedKeys({ ...conf, physics, graphics }).length > 0 ? "custom" : conf.base,
    };
    host.setConf(next);
    sync();
  });

  ownLife.listen(bench, "click", (ev) => {
    const target = ev.target instanceof Element ? ev.target : null;
    if (!target) return;

    const secBtn = target.closest<HTMLButtonElement>(".gsec-h");
    if (secBtn) {
      const id = secBtn.parentElement?.dataset.gsec as SectionId | undefined;
      if (!id) return;
      openSecs[id] = !openSecs[id];
      render();
      const body = bench.querySelector<HTMLElement>(`[data-gsec="${id}"] .gsec-b`);
      if (body) enter(body, { from: { y: -6, opacity: 0 } });
      bench.querySelector<HTMLButtonElement>(`[data-gsec="${id}"] .gsec-h`)?.focus({ preventScroll: true });
      return;
    }

    const presetBtn = target.closest<HTMLButtonElement>("[data-preset]");
    if (presetBtn?.dataset.preset) {
      setPreset(presetBtn.dataset.preset as PresetId);
      return;
    }

    const toolBtn = target.closest<HTMLButtonElement>("[data-tool]");
    if (toolBtn?.dataset.tool) {
      host.setTool(toolBtn.dataset.tool as ToolId);
      sync();
      return;
    }

    const styleBtn = target.closest<HTMLButtonElement>("[data-style]");
    if (styleBtn?.dataset.style) {
      const styleId = styleBtn.dataset.style as NodeStyleId;
      tryStyleActive = null;
      host.tryStyle(null);
      host.setConf({ ...host.conf(), nodeStyle: styleId });
      sync();
      return;
    }

    const actBtn = target.closest<HTMLButtonElement>("[data-gact]");
    if (!actBtn?.dataset.gact) return;
    const act = actBtn.dataset.gact;
    const sel = host.selected();

    if (act === "adv") {
      advOpen = !advOpen;
      render();
      const advB = bench.querySelector<HTMLElement>(".adv-b");
      if (advB) {
        enter(advB, { from: { y: -6, opacity: 0 } });
        bench.querySelector<HTMLElement>(".adv")?.scrollIntoView({
          block: "nearest",
          behavior: isReduced() ? "auto" : "smooth",
        });
      }
      bench.querySelector<HTMLButtonElement>(".adv-t")?.focus({ preventScroll: true });
    } else if (act === "warm") {
      host.warm();
    } else if (act === "pause") {
      host.setPaused(!host.paused());
      sync();
    } else if (act === "step") {
      if (host.paused()) host.step();
    } else if (act === "unpin") {
      host.unpinAll();
      sync();
    } else if (act === "reset") {
      host.reset();
      syncKnobs();
      sync();
    } else if (act === "shuffle") {
      host.shuffle();
    } else if (act === "pin" && sel) {
      const pinned = host.isPinned ? host.isPinned(sel.id) : false;
      host.pin(sel.id, !pinned);
      sync();
    } else if (act === "open" && sel) {
      host.open(sel.id, false);
    } else if (act === "beside" && sel) {
      host.open(sel.id, true);
    }
  });

  ownLife.listen(bench, "pointerover", (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest<HTMLElement>("[data-style]") : null;
    const k = (el?.dataset.style as NodeStyleId | undefined) ?? null;
    if (k !== tryStyleActive) {
      tryStyleActive = k;
      host.tryStyle(k);
    }
  });

  ownLife.listen(bench, "pointerleave", () => {
    if (tryStyleActive !== null) {
      tryStyleActive = null;
      host.tryStyle(null);
    }
  });

  rovingPresets = rovingToolbar(
    bench,
    { controls: () => [...bench.querySelectorAll<HTMLElement>(".pers-c")] },
    ownLife,
  );
  rovingStyles = rovingToolbar(
    bench,
    { controls: () => [...bench.querySelectorAll<HTMLElement>(".style-c")] },
    ownLife,
  );
  rovingTools = rovingToolbar(
    bench,
    { controls: () => [...bench.querySelectorAll<HTMLElement>(".tool-c")] },
    ownLife,
  );

  ownLife.add(
    onReducedMotionChange((reduced) => {
      if (reduced) stopLoop();
      else startLoop();
    }),
  );

  ownLife.add(
    onLanguage(() => {
      if (!disposed) render();
    }),
  );

  render();

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    stopLoop();
    renderLife?.close();
    renderLife = null;
    ownLife.close();
  };

  ownLife.add(() => {
    disposed = true;
    stopLoop();
    renderLife?.close();
    renderLife = null;
  });

  return {
    element: bench,
    sync: () => {
      syncKnobs();
      sync();
    },
    setPhase: (p) => applyPhase(p, p !== phase),
    setState: (state, label) => {
      if (state === stateKind && label === stateLabel) return;
      stateKind = state;
      stateLabel = label;
      const el = bench.querySelector<HTMLElement>(".deck-state");
      if (!el) return;
      const em = el.querySelector("em");
      if (em && em.textContent !== label) em.textContent = label;
      el.dataset.state = state;
      if (state === "moto") el.setAttribute("aria-busy", "true");
      else el.removeAttribute("aria-busy");
    },
    dispose,
  };
}
