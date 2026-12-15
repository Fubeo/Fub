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
        "draw-piu-foglio",
        "draw-piu",
        "draw-piu-h",
        "draw-piu-note",
        "draw-piu-row",
        "draw-piu-label",
        "draw-piu-step",
        "draw-piu-step-b",
        "draw-piu-step-v",
        "draw-piu-act",
        "draw-engine-guide",
        "draw-engine-gx",
        "draw-engine-snapdot",
      ],
    },
  ],
};
