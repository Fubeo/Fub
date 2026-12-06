// Specifiche degli strumenti del grafo (portate da `PLAN-ui/graph.js` righe 476–478, T8).
import type { ToolKind } from "./sim";

export const TOOL_IDS = ["hand", "magnet", "blow", "stir", "heat", "ice", "wave"] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export const TOOL_R = 150;

export const TOOL_K: Record<ToolKind, number> = {
  magnet: 5200,
  blow: 9000,
  stir: 7000,
  heat: 3200,
  ice: 1,
};

export const TOOL_TONE: Record<ToolId, "" | "hot" | "cold"> = {
  hand: "",
  magnet: "",
  blow: "",
  stir: "",
  heat: "hot",
  ice: "cold",
  wave: "",
};

export const TOOL_ICON: Record<ToolId, string> = {
  hand: "grafo-hand",
  magnet: "grafo-magnet",
  blow: "grafo-wave",
  stir: "grafo-stir",
  heat: "grafo-heat",
  ice: "grafo-snow",
  wave: "grafo-shake",
};
