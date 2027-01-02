/** L'anatomia del pezzo `skin/draw-radiale.css` (menu radiale v30c del disegno). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_RADIALE: PartAnatomy = {
  part: "draw-radiale",
  layer: "cornice",
  components: [
    {
      name: "draw-radiale",
      states: SELECTABLE,
      hooks: [
        "draw-radial",
        "draw-radial-at",
        "draw-radial-rs",
        "draw-radial-donut",
        "draw-radial-band",
        "draw-radial-hub-bg",
        "draw-radial-well",
        "draw-radial-hw",
        "draw-radial-hw-hot",
        "draw-radial-notch",
        "draw-radial-notch-on",
        "draw-radial-item",
        "draw-radial-pin",
        "draw-radial-arc-item",
        "draw-radial-sw",
        "draw-radial-sw-none",
        "draw-radial-wdot",
        "draw-radial-plus",
        "draw-radial-fs",
        "draw-radial-center",
        "draw-radial-center-dot",
        "draw-radial-caption",
        "draw-radial-warn",
        "draw-radial-keep",
        "draw-radial-bub",
        "draw-radial-bloom",
        "draw-radial-hw-keep",
        "draw-radial-pulse",
        "draw-radial-flash",
      ],
    },
  ],
};
