/** L'anatomia del pezzo `skin/exv.css` (la vista dei disegni di Excalidraw). */
import { INTERACTIVE, S, SELECTABLE, type PartAnatomy } from "./types";

export const EXV: PartAnatomy = {
  part: "exv",
  layer: "cornice",
  components: [
    {
      name: "exv",
      states: SELECTABLE,
      hooks: ["exv", "exv-body", "exv-stage", "exv-src", "svv-msg"],
    },
    // I tondi dei collegamenti sul disegno: `ob-miss` è quello verso una
    // nota che non c'è ancora, che si crea.
    {
      name: "exv-link",
      states: INTERACTIVE,
      hooks: ["exv-lk", "ob-miss"],
    },
    // Il disegno e il file sono ciò che il file dice: contenuto.
    {
      name: "exv-content",
      layer: "contenuto",
      states: [S("rest"), S("focused")],
      hooks: ["exv-pre", "exv-f-hand", "exv-f-sans", "exv-f-mono"],
    },
  ],
};
