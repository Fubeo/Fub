/** L'anatomia del pezzo `skin/draw-radiale.css` (menu radiale del disegno). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_RADIALE: PartAnatomy = {
  part: "draw-radiale",
  layer: "cornice",
  components: [
    {
      name: "draw-radiale",
      states: SELECTABLE,
      hooks: ["draw-radial-ring", "draw-radial-item", "draw-radial-center", "draw-radial-caption"],
    },
  ],
};
