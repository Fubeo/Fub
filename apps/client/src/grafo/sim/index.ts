// Punto di ingresso pubblico del motore fisico del grafo (T2).
export { G_DT, WOB } from "./constants";
export { alive, organic, PRESETS, PRESET_IDS, type PhysicsConfig, type PresetId } from "./presets";
export { worldStep } from "./step";
export {
  clampN,
  crowd,
  worldCanRest,
  worldLand,
  worldMake,
  worldNear,
  worldPrep,
  worldSeed,
  worldSettle,
  worldShake,
  worldShock,
  worldWake,
  type ToolKind,
  type World,
  type WorldTool,
} from "./world";
export type { NeighborGrid } from "./grid";
export type { QuadTree } from "./tree";
