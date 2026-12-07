/** L'anatomia del pezzo `skin/sollevamento.css` (`piano/cornice-margine`, T2). */
import { REST, type PartAnatomy } from "./types";

export const SOLLEVAMENTO: PartAnatomy = {
  part: "sollevamento",
  layer: "cornice",
  components: [
    {
      name: "lift",
      states: REST,
      hooks: [
        "fub-lift",
        "fub-lift-c",
        "fub-lift-tags",
        "fub-slot",
        "fub-lifted",
        "clip",
        "up",
        "free",
        "home",
        "more",
        "to",
        "app",
        "box",
        "pane",
        "sidebar",
      ],
    },
  ],
};
