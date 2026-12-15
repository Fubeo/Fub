/** L'anatomia del pezzo `skin/draw-opzioni.css` (fila delle opzioni e scheda dello spessore). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_OPZIONI: PartAnatomy = {
  part: "draw-opzioni",
  layer: "cornice",
  components: [
    {
      name: "draw-opzioni",
      states: SELECTABLE,
      hooks: [
        "draw-point-place",
        "draw-point-coord",
        "kit-number",
        "kit-number-box",
        "draw-opzioni",
        "draw-opzioni-sep",
        "draw-opzioni-nome",
        "draw-opzioni-lbl",
        "draw-opzioni-col",
        "draw-opzioni-more",
        "draw-opzioni-wbtn",
        "draw-opzioni-wdot",
        "draw-opzioni-wval",
        "draw-opzioni-step",
        "draw-opzioni-step-b",
        "draw-opzioni-step-v",
        "context-menu",
        "draw-foglio",
        "draw-spessore-foglio",
        "draw-spessore",
        "draw-spessore-carta",
        "draw-spessore-num",
        "draw-spessore-hint",
        "draw-spessore-zoom",
        "draw-spessore-h",
        "draw-spessore-voce",
        "draw-spessore-dot",
        "draw-anello-spessore",
        "draw-editor",
      ],
    },
  ],
};
