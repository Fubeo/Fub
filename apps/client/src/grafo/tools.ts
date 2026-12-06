// Azione degli strumenti di campo di «Modifica» sul mondo del grafo
// (portata da `PLAN-ui/graph.js` righe 483–485, T17).
import { toWorld } from "./camera";
import { worldShock, type ToolKind } from "./sim";
import type { GraphState } from "./state";
import { TOOL_K, TOOL_R, type ToolId } from "./tools-spec";

function isFieldTool(id: ToolId): id is ToolKind {
  return id in TOOL_K;
}

export function setToolField(state: GraphState, x: number, y: number, down: boolean): void {
  const [wx, wy] = toWorld(state.cam, state.W, state.H, x, y);
  state.toolAt = { x, y, down };
  if (down && isFieldTool(state.tool)) {
    state.w.tool = {
      kind: state.tool,
      x: wx,
      y: wy,
      r: TOOL_R / state.cam.k,
      k: TOOL_K[state.tool],
    };
  } else {
    state.w.tool = null;
  }
}

export function triggerShock(state: GraphState, x: number, y: number): void {
  const [wx, wy] = toWorld(state.cam, state.W, state.H, x, y);
  const R = 280 / state.cam.k;
  worldShock(state.w, wx, wy, R * 0.5, 1500);
  if (!state.reduced) {
    state.ripples.push({ x: wx, y: wy, age: 0, r: R });
  }
}
