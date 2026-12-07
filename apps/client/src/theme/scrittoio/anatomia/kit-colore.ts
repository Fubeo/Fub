/** L'anatomia del pezzo `skin/kit-colore.css` (selettore del colore del kit e pozzo). */
import { S, type PartAnatomy } from "./types";

export const KIT_COLORE: PartAnatomy = {
  part: "kit-colore",
  layer: "cornice",
  components: [
    {
      name: "kit-color",
      states: [S("rest"), S("hover"), S("focused"), S("selected")],
      layers: { selected: "segno" },
      hooks: [
        "kit-color",
        "kit-color-group",
        "kit-color-group-title",
        "kit-color-swatches",
        "kit-color-swatch",
        "kit-color-chip",
        "kit-color-check",
        "kit-color-area",
        "kit-color-hue",
        "kit-color-alpha",
        "kit-color-thumb",
        "kit-color-code",
        "kit-color-format",
        "kit-color-input",
        "kit-color-dropper",
        "none",
        "mixed",
        "selected",
      ],
    },
    {
      name: "kit-color-well",
      states: [S("rest"), S("hover"), S("focused")],
      hooks: ["kit-color-well", "kit-color-well-button", "large"],
    },
  ],
};
