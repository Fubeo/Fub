/** L'anatomia del pezzo `skin/draw-vassoio.css` (vassoio, zoom e avvisi del disegno). */
import { S, type PartAnatomy } from "./types";

export const DRAW_VASSOIO: PartAnatomy = {
  part: "draw-vassoio",
  layer: "cornice",
  components: [
    {
      name: "draw-vassoio",
      states: [S("rest")],
      hooks: ["vector-notice"],
    },
  ],
};
