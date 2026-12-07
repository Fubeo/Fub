// Configurazione persistente del grafo v3 (`fub.graph.conf.v3`, T6).
// Sta in `localStorage` perché è una preferenza visiva di questa macchina,
// non contenuto del vault.
import { lookOf, NODE_STYLE_IDS, type GraphArrows, type Graphics, type NodeStyleId } from "./looks";
import { PRESETS, PRESET_IDS, type PhysicsConfig, type PresetId } from "./sim";

export const CONF_KEY_V3 = "fub.graph.conf.v3";
export const CONF_KEY_V2 = "fub.graph.conf.v2";

export interface GraphConf {
  v: 3;
  physics: PhysicsConfig;
  graphics: Graphics;
  preset: PresetId | "custom";
  base: PresetId;
  nodeStyle: NodeStyleId;
}

export const KNOB_RANGES = {
  spread: [0.5, 2.5],
  springStiffness: [0.002, 1],
  temperature: [0, 900],
  labelDensity: [0, 1],
  repulsion: [100, 20000],
  baseLength: [30, 400],
  gravity: [0, 0.2],
  swirl: [-2, 2],
  springDamping: [0, 1],
  degreeWeight: [0, 3],
  bounce: [0, 1],
  friction: [0.5, 0.999],
  maxSpeed: [100, 4000],
  cooling: [0.9, 0.999],
  nodeSize: [0.5, 2.5],
  sizeByDegree: [0, 2],
  wobble: [0, 1],
  edgeWidth: [0.5, 3],
  edgeOpacity: [0.15, 1],
  edgeCurvature: [0, 1],
  labelSize: [0.85, 1.4],
  jitter: [0, 1],
  theta: [0.5, 1.4],
} as const;

type KnobKey = keyof typeof KNOB_RANGES;

const V2_TO_V3_BASE: Record<string, PresetId> = {
  organica: "organico",
  gelatina: "elastico",
  costellazione: "arioso",
  alveare: "compatto",
  nebulosa: "arioso",
  rigido: "lettura",
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isPresetId(v: unknown): v is PresetId {
  return typeof v === "string" && (PRESET_IDS as readonly string[]).includes(v);
}

function isNodeStyleId(v: unknown): v is NodeStyleId {
  return typeof v === "string" && (NODE_STYLE_IDS as readonly string[]).includes(v);
}

function isArrows(v: unknown): v is GraphArrows {
  return v === "never" || v === "hover" || v === "always";
}

function clampKnob(key: KnobKey, value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const [lo, hi] = KNOB_RANGES[key];
  return value < lo ? lo : value > hi ? hi : value;
}

function defaultConf(): GraphConf {
  return {
    v: 3,
    physics: PRESETS.organico(),
    graphics: lookOf("organico"),
    preset: "organico",
    base: "organico",
    nodeStyle: "cerchi",
  };
}

function sanitizePhysics(raw: unknown, base: PhysicsConfig): PhysicsConfig {
  if (!isRecord(raw)) return { ...base };
  return {
    repulsion: clampKnob("repulsion", raw.repulsion, base.repulsion),
    baseLength: clampKnob("baseLength", raw.baseLength, base.baseLength),
    spread: clampKnob("spread", raw.spread, base.spread),
    springStiffness: clampKnob("springStiffness", raw.springStiffness, base.springStiffness),
    springDamping: clampKnob("springDamping", raw.springDamping, base.springDamping),
    gravity: clampKnob("gravity", raw.gravity, base.gravity),
    friction: clampKnob("friction", raw.friction, base.friction),
    maxSpeed: clampKnob("maxSpeed", raw.maxSpeed, base.maxSpeed),
    degreeWeight: clampKnob("degreeWeight", raw.degreeWeight, base.degreeWeight),
    collisions: typeof raw.collisions === "boolean" ? raw.collisions : base.collisions,
    theta: clampKnob("theta", raw.theta, base.theta),
    jitter: clampKnob("jitter", raw.jitter, base.jitter),
    cooling: clampKnob("cooling", raw.cooling, base.cooling),
    bounce: clampKnob("bounce", raw.bounce, base.bounce),
    temperature: clampKnob("temperature", raw.temperature, base.temperature),
    swirl: clampKnob("swirl", raw.swirl, base.swirl),
  };
}

function sanitizeGraphics(raw: unknown, base: Graphics): Graphics {
  if (!isRecord(raw)) return { ...base };
  return {
    pulse: typeof raw.pulse === "boolean" ? raw.pulse : base.pulse,
    trail: typeof raw.trail === "boolean" ? raw.trail : base.trail,
    grid: typeof raw.grid === "boolean" ? raw.grid : base.grid,
    arrows: isArrows(raw.arrows) ? raw.arrows : base.arrows,
    edgeCurvature: clampKnob("edgeCurvature", raw.edgeCurvature, base.edgeCurvature),
    edgeOpacity: clampKnob("edgeOpacity", raw.edgeOpacity, base.edgeOpacity),
    edgeWidth: clampKnob("edgeWidth", raw.edgeWidth, base.edgeWidth),
    labelDensity: clampKnob("labelDensity", raw.labelDensity, base.labelDensity),
    labelSize: clampKnob("labelSize", raw.labelSize, base.labelSize),
    wobble: clampKnob("wobble", raw.wobble, base.wobble),
    nodeSize: clampKnob("nodeSize", raw.nodeSize, base.nodeSize),
    sizeByDegree: clampKnob("sizeByDegree", raw.sizeByDegree, base.sizeByDegree),
  };
}

function sameGraphics(a: Graphics, b: Graphics): boolean {
  return (
    a.pulse === b.pulse &&
    a.trail === b.trail &&
    a.grid === b.grid &&
    a.arrows === b.arrows &&
    a.edgeCurvature === b.edgeCurvature &&
    a.edgeOpacity === b.edgeOpacity &&
    a.edgeWidth === b.edgeWidth &&
    a.labelDensity === b.labelDensity &&
    a.labelSize === b.labelSize &&
    a.wobble === b.wobble &&
    a.nodeSize === b.nodeSize &&
    a.sizeByDegree === b.sizeByDegree
  );
}

function sanitizeConf(raw: unknown): GraphConf {
  if (!isRecord(raw)) return defaultConf();
  const base: PresetId = isPresetId(raw.base)
    ? raw.base
    : isPresetId(raw.preset)
      ? raw.preset
      : "organico";
  const preset: PresetId | "custom" =
    raw.preset === "custom" ? "custom" : isPresetId(raw.preset) ? raw.preset : base;
  const nodeStyle: NodeStyleId = isNodeStyleId(raw.nodeStyle) ? raw.nodeStyle : "cerchi";
  const baseP = PRESETS[base]();
  const baseG = lookOf(base);
  if (preset === "custom") {
    return {
      v: 3,
      physics: sanitizePhysics(raw.physics, baseP),
      graphics: sanitizeGraphics(raw.graphics, baseG),
      preset: "custom",
      base,
      nodeStyle,
    };
  }
  return {
    v: 3,
    physics: PRESETS[preset](),
    graphics: lookOf(preset),
    preset,
    base: preset,
    nodeStyle,
  };
}

function migrateV2(raw: unknown): GraphConf {
  if (!isRecord(raw)) return defaultConf();
  const oldPreset = typeof raw.preset === "string" ? raw.preset : "";
  const base: PresetId = V2_TO_V3_BASE[oldPreset] ?? "organico";
  const physics = PRESETS[base]();
  const baseG = lookOf(base);
  const g: Graphics = { ...baseG };
  const oldG = isRecord(raw.graphics) ? raw.graphics : null;
  if (oldG) {
    if (typeof oldG.pulse === "boolean") g.pulse = oldG.pulse;
    if (typeof oldG.trail === "boolean") g.trail = oldG.trail;
    if (typeof oldG.grid === "boolean") g.grid = oldG.grid;
    if (typeof oldG.arrows === "boolean") g.arrows = oldG.arrows ? "always" : "never";
    g.labelDensity = clampKnob("labelDensity", oldG.labelDensity, g.labelDensity);
    g.wobble = clampKnob("wobble", oldG.wobble, g.wobble);
    g.nodeSize = clampKnob("nodeSize", oldG.nodeSize, g.nodeSize);
    g.edgeWidth = clampKnob("edgeWidth", oldG.edgeWidth, g.edgeWidth);
  }
  const preset: PresetId | "custom" = sameGraphics(g, baseG) ? base : "custom";
  return { v: 3, physics, graphics: g, preset, base, nodeStyle: "cerchi" };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadConf(storage: StorageLike = globalThis.localStorage): GraphConf {
  try {
    const rawV3 = storage.getItem(CONF_KEY_V3);
    if (rawV3 !== null) {
      return sanitizeConf(JSON.parse(rawV3));
    }
    const rawV2 = storage.getItem(CONF_KEY_V2);
    if (rawV2 !== null) {
      return migrateV2(JSON.parse(rawV2));
    }
  } catch {
    return defaultConf();
  }
  return defaultConf();
}

export function saveConf(conf: GraphConf, storage: StorageLike = globalThis.localStorage): void {
  try {
    const clean = sanitizeConf(conf);
    storage.setItem(CONF_KEY_V3, JSON.stringify(clean));
  } catch {
    // quota o modalità privata: il grafo vive anche senza memoria
  }
}
