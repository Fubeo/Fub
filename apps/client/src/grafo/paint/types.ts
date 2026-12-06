// Tipi della scena di disegno del grafo (T8).
import type { GraphConf } from "../config";
import type { LabelMemory } from "../labels";
import type { Graphics } from "../looks";
import type { World } from "../sim";
import type { ToolId } from "../tools-spec";

export type NodeKind = "note" | "tag" | "file" | "ghost";

export interface NodeMeta {
  id: string;
  t: string;
  kind: NodeKind;
  g: number;
  deg: number;
  fake?: boolean;
}

export interface ThemeColors {
  text: string;
  muted: string;
  line: string;
  edge: string;
  soft: string;
  accent: string;
  wash: string;
  sheet: string;
  chip: string;
  node: string;
  g: readonly string[];
  dark: boolean;
  font: string;
}

export interface Ripple {
  x: number;
  y: number;
  age: number;
  r: number;
  range?: number;
}

export interface PathIx {
  ix: readonly (number | undefined)[];
  set: ReadonlySet<number>;
  end: ReadonlySet<number>;
  edges: readonly (readonly number[])[];
  ok: boolean;
}

export interface NodeStylePaintState {
  col: string;
  C: ThemeColors;
  k: number;
  seed: boolean;
  open: boolean;
  pulse: number | null;
}

export interface NodeStyle {
  name: string;
  desc: string;
  scale: number;
  min?: number;
  shape(c: CanvasRenderingContext2D, n: Pick<NodeMeta, "kind">, x: number, y: number, r: number): void;
  paint(c: CanvasRenderingContext2D, n: Pick<NodeMeta, "kind" | "t" | "deg">, x: number, y: number, r: number, st: NodeStylePaintState): void;
}

export interface PathLayer {
  frame: boolean;
  ix(): PathIx | null;
  bounds(ix: PathIx): [number, number, number, number];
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
  ): boolean;
  rings(c: CanvasRenderingContext2D, st: NodeStyle): void;
}

export interface SpriteEntry {
  cv: HTMLCanvasElement;
  pad: number;
  size: number;
}

export interface HighlightEntry {
  i: number;
  v: number;
  to: number;
}

export interface ToolCursor {
  x: number;
  y: number;
  down: boolean;
}

export interface DrawScene {
  W: number;
  H: number;
  dpr: number;
  cam: { x: number; y: number; k: number };
  C: ThemeColors;
  conf: GraphConf;
  w: World;
  meta: readonly NodeMeta[];
  sx: Float32Array;
  sy: Float32Array;
  rr: Float32Array;
  a: Float32Array;
  ws: Float32Array;
  wa: Float32Array;
  wv: Float32Array;
  sprites: Map<string, SpriteEntry>;
  hl: HighlightEntry[];
  near: Map<number, number>;
  adjO: Int32Array;
  adjE: Int32Array;
  hover: number;
  focus: number;
  sel: number;
  lit: number;
  hot: boolean;
  paused: boolean;
  panned: boolean;
  to: { x: number; y: number; k: number } | null;
  ripples: Ripple[];
  toolAt: ToolCursor | null;
  tool: ToolId;
  mode: "esplora" | "modifica";
  seed: number;
  open: ReadonlySet<number>;
  q: string;
  only: number | null;
  try: GraphConf["nodeStyle"] | null;
  labels: LabelMemory;
  reduced: boolean;
}
