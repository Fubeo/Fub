/** L'anatomia del pezzo `skin/jump.css` (`piano/cornice-impostazioni`, T5). */
import { REST, type PartAnatomy } from "./types";

export const JUMP: PartAnatomy = {
  part: "jump",
  layer: "cornice",
  components: [
    {
      name: "jump-overlay",
      states: REST,
      hooks: ["jump-layer", "jump-mark"],
    },
  ],
};
