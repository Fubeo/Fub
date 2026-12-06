/** L'anatomia del pezzo `skin/vassoio.css` (T3). */
import { INTERACTIVE, type PartAnatomy } from "./types";

export const VASSOIO: PartAnatomy = {
  part: "vassoio",
  layer: "cornice",
  components: [
    {
      name: "vassoio",
      states: INTERACTIVE,
      hooks: ["gbar", "grow", "gb", "gsep", "gfilter"],
    },
  ],
};
