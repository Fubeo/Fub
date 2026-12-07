// Cache di stampini (sprite) per nodi del grafo (portata da `PLAN-ui/graph.js` righe 135–138, T8).
import type { NodeStyleId } from "../looks";
import type { DrawScene, NodeMeta, NodeStyle, NodeStylePaintState, SpriteEntry } from "./types";

export function sprite(
  scene: Pick<DrawScene, "sprites" | "dpr">,
  key: NodeStyleId,
  st: NodeStyle,
  col: string,
  r: number,
  m: Pick<NodeMeta, "kind" | "t" | "deg">,
  S_: NodeStylePaintState,
): SpriteEntry | null {
  const id = `${key}|${col}|${r}|${m.kind}|${S_.seed ? 1 : 0}${S_.open ? 1 : 0}`;
  let s = scene.sprites.get(id);
  if (!s) {
    const pad = Math.ceil(r * (key === "sfumato" ? 2.1 : 1.3) + 3);
    const size = pad * 2;
    const cv = document.createElement("canvas");
    cv.width = cv.height = Math.ceil(size * scene.dpr);
    const c = cv.getContext("2d");
    if (!c) return null;
    c.setTransform(scene.dpr, 0, 0, scene.dpr, 0, 0);
    st.paint(c, m, pad, pad, r, { ...S_, pulse: null });
    s = { cv, pad, size };
    if (scene.sprites.size > 900) scene.sprites.clear();
    scene.sprites.set(id, s);
  }
  return s;
}
