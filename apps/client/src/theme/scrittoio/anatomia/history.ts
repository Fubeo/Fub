/** L'anatomia del pezzo `skin/history.css`. La cronologia ad albero e l'anteprima versione (`piano/cronologia-albero`, T6). */
import { REST, S, type PartAnatomy } from "./types";

export const HISTORY: PartAnatomy = {
  part: "history",
  layer: "cornice",
  components: [
    {
      name: "preview-banner",
      states: REST,
      hooks: ["pane", "is-version-preview", "format-bar", "version-preview", "preview-banner", "grow"],
    },
    {
      name: "preview-banner-btn",
      states: [S("rest"), S("hover"), S("pressed"), S("focused")],
      hooks: ["preview-banner-btn", "is-primary", "is-icon"],
    },
    {
      name: "version-preview-page",
      states: REST,
      hooks: ["version-preview-page", "dif-add", "dif-chg", "dif-del", "dif-gone", "version-preview-cannot-show"],
    },
    {
      name: "history-row",
      states: [S("rest"), S("hover"), S("focused"), S("selected")],
      hooks: ["box", "history-tree", "history-row", "is-folded", "day", "lbl"],
    },
    {
      name: "history-rails",
      states: REST,
      hooks: ["history-rails", "live", "head", "halo", "kept"],
    },
    {
      name: "history-delta",
      states: REST,
      hooks: ["history-delta", "p", "m"],
    },
    {
      name: "history-actions",
      states: REST,
      hooks: ["history-actions", "titlebar-btn"],
    },
  ],
};
