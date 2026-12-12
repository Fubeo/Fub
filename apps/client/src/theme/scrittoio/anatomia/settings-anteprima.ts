/** L'anatomia del pezzo `skin/settings-anteprima.css` (`piano/cornice-impostazioni`, T2). */
import { SELECTABLE, type PartAnatomy } from "./types";

export const SETTINGS_ANTEPRIMA: PartAnatomy = {
  part: "settings-anteprima",
  layer: "cornice",
  components: [
    {
      name: "settings-preview",
      states: SELECTABLE,
      hooks: [
        "prefs-font",
        "prefs-hue",
        "prefs-hue-value",
        "prefs-preview",
        "prefs-preview-action",
        "prefs-preview-link",
        "prefs-preview-row",
        "prefs-preview-row--selected",
        "prefs-preview-sheet",
        "prefs-preview-side",
        "prefs-preview-title",
        "prefs-space-bar",
        "prefs-space-end",
        "prefs-space-figure",
        "prefs-space-foot",
        "prefs-space-sheet",
        "prefs-space-side",
        "prefs-space-step",
        "prefs-space-stop",
        "prefs-swatch",
        "prefs-swatch--custom",
        "prefs-swatch-mark",
        "prefs-theme-entries",
      ],
    },
  ],
};
