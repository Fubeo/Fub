/** L'anatomia del pezzo `skin/draw-griglia.css` (foglio Spazio di lavoro, griglia e guide). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_GRIGLIA: PartAnatomy = {
  part: "draw-griglia",
  layer: "cornice",
  components: [
    {
      name: "draw-griglia",
      states: SELECTABLE,
      hooks: [
        "context-menu",
        "draw-foglio",
        "draw-piu-foglio",
        "draw-piu",
        "draw-piu-h",
        "draw-piu-note",
        "draw-piu-row",
        "draw-piu-label",
        "draw-piu-step",
        "setting-step-btn",
        "setting-step-v",
        "draw-piu-act",
        "draw-engine-guide",
        "draw-engine-gx",
        "draw-engine-snapdot",
      ],
    },
  ],
};
