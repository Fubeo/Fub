/** L'anatomia del pezzo `cornice`: pulsante della barra, pastiglia che scivola e scelta a segmenti. */
import { REST, S, SELECTABLE, type PartAnatomy } from "./types";

export const CORNICE: PartAnatomy = {
  part: "cornice",
  layer: "cornice",
  components: [
    {
      name: "titlebar-button",
      states: SELECTABLE,
      hooks: ["titlebar-btn", "titlebar-btn--m", "titlebar-btn--icon", "rail-btn", "mode-btn"],
    },
    { name: "notices", states: [S("rest"), S("selected")], hooks: ["ha-novita", "in-corso"] },
    { name: "selection-glide", states: REST, hooks: ["sel-glide", "sel-glide--small"] },
    { name: "segmented-pill", states: SELECTABLE, hooks: ["segm", "thumb"] },
  ],
};
