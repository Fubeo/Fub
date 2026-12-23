/** L'anatomia del pezzo `skin/settings-figure.css`: le card a scelta e le loro
 *  figure. Le finestrine (`.pw`) sono di `settings-anteprima-scene`. */
import { S, SELECTABLE, type PartAnatomy } from "./types";

export const SETTINGS_FIGURE: PartAnatomy = {
  part: "settings-figure",
  layer: "cornice",
  components: [
    {
      name: "setting-cards",
      states: SELECTABLE,
      hooks: [
        "setting-card",
        "setting-card-art",
        "setting-card-label",
        "setting-card-note",
        "setting-cards",
      ],
    },
    {
      name: "setting-figures",
      states: [S("rest")],
      hooks: [
        "fg-bar",
        "fg-clock",
        "fg-code",
        "fg-dia",
        "fg-doc",
        "fg-l",
        "fg-line",
        "fg-mode",
        "fg-peek",
        "fg-props",
        "fg-rev",
        "fg-s",
        "fg-we",
        "fg-week",
        "fg-win",
        "pw",
        "setting-face",
        "setting-face-big",
        "setting-face-line",
      ],
    },
  ],
};
