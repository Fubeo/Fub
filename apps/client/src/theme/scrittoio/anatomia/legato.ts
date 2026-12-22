/** L'anatomia del pezzo `skin/legato.css` (`piano/cornice-margine`, T14). */
import { REST, type PartAnatomy } from "./types";

export const LEGATO: PartAnatomy = {
  part: "legato",
  layer: "cornice",
  components: [
    {
      name: "chain-button",
      states: REST,
      hooks: ["lk-btn", "pane-head", "titlebar-btn"],
    },
    {
      name: "resume-pill",
      states: REST,
      hooks: ["rp-pill"],
    },
    {
      name: "read-progress",
      states: REST,
      hooks: ["pane", "ph-doc", "rp-bar", "sw-read"],
    },
  ],
};
