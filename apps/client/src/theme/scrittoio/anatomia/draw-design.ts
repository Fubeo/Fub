/** L'anatomia del pezzo `skin/draw-design.css` (testa del Design nel disegno). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_DESIGN: PartAnatomy = {
  part: "draw-design",
  layer: "cornice",
  components: [
    {
      name: "draw-design-testa",
      states: SELECTABLE,
      hooks: [
        "draw-design-testa-h",
        "draw-design-testa-b",
        "draw-design-testa-more",
        "draw-design-testa-simi",
        "draw-design-testa-kv",
        "draw-design-testa-crow",
        "draw-design-testa-sh",
        "draw-design-testa-shb",
      ],
    },
    {
      name: "draw-properties-step",
      states: SELECTABLE,
      hooks: ["draw-properties-step", "setting-step", "setting-step-input", "setting-step-btn", "draw-properties-input"],
    },
  ],
};
