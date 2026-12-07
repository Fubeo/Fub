/** L'anatomia del pezzo `skin/draw-vassoio.css` (vassoio, zoom e avvisi del disegno). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_VASSOIO: PartAnatomy = {
  part: "draw-vassoio",
  layer: "cornice",
  components: [
    {
      name: "draw-vassoio",
      states: SELECTABLE,
      hooks: ["vector-notice", "draw-vassoio", "draw-vassoio-what", "draw-vassoio-cam", "draw-zoom-row", "draw-zoom-preset"],
    },
  ],
};
