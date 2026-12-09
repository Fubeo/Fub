/** L'anatomia del pezzo `skin/exv.css` (la vista dei disegni di Excalidraw). */
import { S, SELECTABLE, type PartAnatomy } from "./types";

export const EXV: PartAnatomy = {
  part: "exv",
  layer: "cornice",
  components: [
    {
      name: "exv",
      states: SELECTABLE,
      hooks: ["exv", "exv-body", "exv-stage", "exv-src", "svv-msg"],
    },
    // Il disegno e il file sono ciò che il file dice: contenuto.
    {
      name: "exv-content",
      layer: "contenuto",
      states: [S("rest"), S("focused")],
      hooks: ["exv-svg", "exv-pre", "exv-f-hand", "exv-f-sans", "exv-f-mono"],
    },
  ],
};
