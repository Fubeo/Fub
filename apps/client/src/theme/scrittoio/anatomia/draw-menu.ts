/** L'anatomia del pezzo `skin/draw-menu.css` (menu del disegno a due piani). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_MENU: PartAnatomy = {
  part: "draw-menu",
  layer: "cornice",
  components: [
    {
      name: "draw-menu",
      states: SELECTABLE,
      hooks: ["draw-menu-foglio", "draw-menu-gruppo", "draw-menu-elenco", "ico", "danger", "svz-where", "svz-why", "svz-sub", "sec", "menu-note"],
    },
  ],
};
