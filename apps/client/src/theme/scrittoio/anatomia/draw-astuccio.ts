/** L'anatomia del pezzo `skin/draw-astuccio.css` (astuccio del disegno nella cornice). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_ASTUCCIO: PartAnatomy = {
  part: "draw-astuccio",
  layer: "cornice",
  components: [
    {
      name: "draw-astuccio",
      states: SELECTABLE,
      hooks: [
        "draw-astuccio",
        "draw-astuccio-grande",
        "draw-astuccio-btn",
        "draw-astuccio-freccia",
        "draw-astuccio-cerca",
        "draw-astuccio-fs-f",
        "draw-astuccio-fs-s",
        "draw-astuccio-fs-none",
        "draw-astuccio-miei",
        "draw-astuccio-casa",
      ],
    },
  ],
};
