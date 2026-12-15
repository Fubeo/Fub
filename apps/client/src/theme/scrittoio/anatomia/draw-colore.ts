/** L'anatomia del pezzo `skin/draw-colore.css` (sezione Colore del Design, contagocce e campione). */
import { S, type PartAnatomy } from "./types";

export const DRAW_COLORE: PartAnatomy = {
  part: "draw-colore",
  layer: "cornice",
  components: [
    {
      name: "color-section",
      states: [S("rest"), S("focused"), S("disabled")],
      hooks: [
        "draw-color",
        "draw-color-wells",
        "draw-color-label",
        "draw-color-active",
        "draw-color-actions",
        "kit-color-well",
        "kit-color-well-button",
        "kit-color-well-name",
        "kit-button",
        "draw-colore-foglio",
        "draw-colore-corpo",
        "draw-colore-fill-row",
        "draw-colore-pick",
        "draw-colore-lente",
      ],
    },
  ],
};
