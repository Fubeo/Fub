/** L'anatomia del pezzo `skin/draw-fogli.css` (tendina, cassetto e ricerca del disegno). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_FOGLI: PartAnatomy = {
  part: "draw-fogli",
  layer: "cornice",
  components: [
    {
      name: "draw-drawer",
      states: SELECTABLE,
      hooks: [
        "kit-popover",
        "draw-drawer-popover",
        "draw-drawer",
        "draw-drawer-head",
        "draw-drawer-title",
        "draw-drawer-note",
        "draw-drawer-field",
        "draw-drawer-groups",
        "draw-drawer-group",
        "draw-drawer-heading",
        "draw-drawer-grid",
        "draw-drawer-tool",
        "draw-drawer-icon",
        "draw-drawer-name",
        "draw-drawer-keys",
        "draw-drawer-empty",
        "draw-drawer-edit",
        "draw-foglio",
        "draw-foglio-esce",
      ],
    },
  ],
};
