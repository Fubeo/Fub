/** L'anatomia del pezzo `skin/draw-opzioni.css` (fila delle opzioni e scheda dello spessore). */
import { S, type PartAnatomy } from "./types";

export const DRAW_OPZIONI: PartAnatomy = {
  part: "draw-opzioni",
  layer: "cornice",
  components: [
    {
      name: "draw-opzioni",
      states: [S("rest"), S("focused")],
      hooks: ["draw-point-place", "draw-point-coord", "kit-number", "kit-number-box"],
    },
  ],
};
