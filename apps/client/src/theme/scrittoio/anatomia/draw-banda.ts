/** L'anatomia del pezzo `skin/draw-banda.css` (banda in fondo alla tavola e menu zoom). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_BANDA: PartAnatomy = {
  part: "draw-banda",
  layer: "cornice",
  components: [
    {
      name: "draw-zoom-menu",
      states: SELECTABLE,
      hooks: [
        "kit-popover",
        "draw-zoom-popover",
        "draw-zoom-body",
        "draw-zoom-menu",
        "draw-zoom-item",
        "draw-zoom-separator",
        "draw-zoom-field",
      ],
    },
    {
      name: "draw-banda",
      states: SELECTABLE,
      hooks: ["draw-banda", "draw-banda-b", "draw-banda-on", "draw-banda-what", "draw-banda-grow"],
    },
  ],
};
