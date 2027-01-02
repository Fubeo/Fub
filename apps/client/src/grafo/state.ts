// Stato di una singola istanza del grafo (portato da `PLAN-ui/graph.js` righe 28–34, T10).
// Nessuno stato di modulo: ogni grafo ha il proprio stato.
import type { GraphMode } from "../panels/graph-pane";
import type { Camera } from "./camera";
import type { GraphConf } from "./config";
import { createLabelMemory, type LabelMemory } from "./labels";
import type {
  DrawScene,
  HighlightEntry,
  NodeMeta,
  PathLayer,
  Ripple,
  SpriteEntry,
  ThemeColors,
  ToolCursor,
} from "./paint/types";
import { worldMake, type World } from "./sim";
import type { ToolId } from "./tools-spec";

export type PhaseKind = "" | "solido" | "liquido" | "gas";

export interface PhaseEma {
  n: number;
  x: Float32Array;
  y: Float32Array;
  d: number;
  t: number;
}

export interface GraphState extends DrawScene {
  w: World;
  meta: NodeMeta[];
  idx: Map<string, number>;
  a: Float32Array;
  ws: Float32Array;
  wv: Float32Array;
  wa: Float32Array;
  sx: Float32Array;
  sy: Float32Array;
  rr: Float32Array;
  adjO: Int32Array;
  adjE: Int32Array;
  cam: Camera;
  to: Camera | null;
  follow: boolean;
  last: number;
  acc: number;
  hot: boolean;
  asleep: boolean;
  down: boolean;
  slow: number;
  hover: number;
  focus: number;
  sel: number;
  hl: HighlightEntry[];
  near: Map<number, number>;
  q: string;
  only: number | null;
  W: number;
  H: number;
  dpr: number;
  lit: number;
  litTo: number;
  pos: Map<string, [number, number]>;
  pins: Set<string>;
  ready: boolean;
  C: ThemeColors;
  colorKey: string;
  shuffle: number;
  try: GraphConf["nodeStyle"] | null;
  mode: GraphMode;
  conf: GraphConf;
  ripples: Ripple[];
  tool: ToolId;
  toolAt: ToolCursor | null;
  paused: boolean;
  panned: boolean;
  speed: number;
  load: number;
  ms: number;
  fps: number;
  labels: LabelMemory;
  sprites: Map<string, SpriteEntry>;
  ema: PhaseEma | null;
  phase: PhaseKind;
  pulse: Float32Array;
  pulseAt: number;
  seedId: string | null;
  seed: number;
  openIds: Set<string>;
  open: Set<number>;
  groups: readonly string[];
  reduced: boolean;
  path: PathLayer | null;
}

const F0 = (): Float32Array => new Float32Array(0);

const FALLBACK_COLORS: ThemeColors = {
  text: "#222222",
  muted: "#666666",
  line: "#d8d5cf",
  edge: "#b8b4ad",
  soft: "#d2cec7",
  accent: "#3b6ea5",
  wash: "rgba(59, 110, 165, 0.14)",
  sheet: "#ffffff",
  chip: "#f2f0ec",
  node: "#5a6572",
  g: ["#3b6ea5", "#2f855a", "#b7791f", "#9b2c2c", "#6b46c1", "#2c7a7b", "#b83280", "#4a5568"],
  dark: false,
  font: "system-ui, sans-serif",
};

export function createGraphState(
  conf: GraphConf,
  layout?: { at: ReadonlyMap<string, [number, number]>; pins: ReadonlySet<string> },
): GraphState {
  const pos = new Map<string, [number, number]>();
  if (layout) {
    for (const [id, pt] of layout.at) pos.set(id, [pt[0], pt[1]]);
  }
  return {
    w: worldMake(0, 0),
    meta: [],
    idx: new Map(),
    a: F0(),
    ws: F0(),
    wv: F0(),
    wa: F0(),
    sx: F0(),
    sy: F0(),
    rr: F0(),
    adjO: new Int32Array(1),
    adjE: new Int32Array(0),
    cam: { x: 0, y: 0, k: 1 },
    to: null,
    follow: true,
    last: 0,
    acc: 0,
    hot: false,
    asleep: true,
    down: false,
    slow: 0,
    hover: -1,
    focus: -1,
    sel: -1,
    hl: [],
    near: new Map(),
    q: "",
    only: null,
    W: 0,
    H: 0,
    dpr: 1,
    lit: 0,
    litTo: 0,
    pos,
    pins: new Set(layout?.pins),
    ready: false,
    C: FALLBACK_COLORS,
    colorKey: "",
    shuffle: 0,
    try: null,
    mode: "esplora",
    conf,
    ripples: [],
    tool: "hand",
    toolAt: null,
    paused: false,
    panned: false,
    speed: 1,
    load: 0,
    ms: 0,
    fps: 60,
    labels: createLabelMemory(),
    sprites: new Map(),
    ema: null,
    phase: "",
    pulse: new Float32Array(96),
    pulseAt: 0,
    seedId: null,
    seed: -1,
    openIds: new Set(),
    open: new Set(),
    groups: [],
    reduced: false,
    path: null,
  };
}
