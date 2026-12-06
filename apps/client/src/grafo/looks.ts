// Aspetti dei preset del grafo (portati da `PLAN-ui/graph.js` righe 16–26, T6).
import type { PresetId } from "./sim";

export type GraphArrows = "never" | "hover" | "always";

export const NODE_STYLE_IDS = ["cerchi", "sfumato", "anelli"] as const;
export type NodeStyleId = (typeof NODE_STYLE_IDS)[number];

export interface Graphics {
  pulse: boolean;
  trail: boolean;
  grid: boolean;
  arrows: GraphArrows;
  edgeCurvature: number;
  edgeOpacity: number;
  edgeWidth: number;
  labelDensity: number;
  labelSize: number;
  wobble: number;
  nodeSize: number;
  sizeByDegree: number;
}

export const gfxDefault = (): Graphics => ({
  pulse: true,
  trail: false,
  grid: true,
  arrows: "hover",
  edgeCurvature: 0.5,
  edgeOpacity: 0.7,
  edgeWidth: 1,
  labelDensity: 0.5,
  labelSize: 1,
  wobble: 0.5,
  nodeSize: 1,
  sizeByDegree: 1,
});

/* l'aspetto che ogni preset porta con sé: solo ciò che cambia rispetto a quello di serie (le forze stanno in PRESETS, nel motore) */
export const LOOKS: Record<PresetId, Partial<Graphics>> = {
  lettura: { labelDensity: 0.85, labelSize: 1.04, edgeCurvature: 0, edgeOpacity: 0.62, wobble: 0, pulse: false, grid: false },
  organico: {},
  compatto: { nodeSize: 0.9, labelDensity: 0.38, labelSize: 0.96, edgeCurvature: 0.35 },
  densa: { nodeSize: 0.7, sizeByDegree: 1.5, edgeWidth: 0.8, edgeOpacity: 0.46, edgeCurvature: 0, labelDensity: 0.2, labelSize: 0.94, wobble: 0, pulse: false },
  arioso: { labelDensity: 0.7, edgeCurvature: 0.8, edgeOpacity: 0.62 },
  elastico: { wobble: 1, edgeCurvature: 0.7 },
};

export const lookOf = (k: PresetId): Graphics => ({ ...gfxDefault(), ...LOOKS[k] });
