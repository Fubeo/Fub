/** L'anatomia del pezzo `skin/draw-fogli.css` (tendina, cassetto e ricerca del disegno). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_FOGLI: PartAnatomy = {
  part: "draw-fogli",
  layer: "cornice",
  components: [
    {
      name: "draw-fogli",
      states: SELECTABLE,
      hooks: [
        "draw-cassetto",
        "draw-cassetto-corpo",
        "draw-cassetto-errore",
        "draw-cassetto-errore-foglio",
        "svz-dh",
        "svz-famnav",
        "svz-cols",
        "svz-col",
        "svz-fam",
        "svz-cur",
        "settings-btn",
        "draw-foglio",
        "draw-foglio-esce",
        "draw-ricerca",
        "draw-ricerca-riprova",
        "svz-sr",
        "svz-chips",
        "svz-go",
        "svz-res",
        "svz-on",
        "svz-where",
        "svz-why",
        "svz-allx",
        "sec",
        "menu-note",
        "ico",
      ],
    },
  ],
};
