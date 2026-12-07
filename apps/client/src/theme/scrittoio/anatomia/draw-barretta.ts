/** L'anatomia del pezzo `skin/draw-barretta.css` (barretta sopra la scelta nel disegno). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_BARRETTA: PartAnatomy = {
  part: "draw-barretta",
  layer: "cornice",
  components: [
    {
      name: "draw-barretta",
      states: SELECTABLE,
      hooks: [
        "draw-arrange",
        "draw-arrange-input",
        "draw-arrange-suffix",
        "draw-barretta",
        "draw-barretta-btn",
        "draw-barretta-text",
        "draw-barretta-sep",
      ],
    },
  ],
};
