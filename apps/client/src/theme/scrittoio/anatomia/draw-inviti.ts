/** L'anatomia del pezzo `skin/draw-inviti.css` (foglio vuoto, pastiglia e suggerimento spostamento). */
import { REST, type PartAnatomy } from "./types";

export const DRAW_INVITI: PartAnatomy = {
  part: "draw-inviti",
  layer: "cornice",
  components: [
    {
      name: "draw-inviti",
      states: REST,
      hooks: ["draw-foglio-vuoto", "draw-move-pill", "draw-move-hint"],
    },
  ],
};
