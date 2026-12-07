/** L'anatomia del pezzo `skin/settings-temi.css` (`piano/cornice-impostazioni`, T2). */
import { REST, SELECTABLE, type PartAnatomy } from "./types";

export const SETTINGS_TEMI: PartAnatomy = {
  part: "settings-temi",
  layer: "cornice",
  components: [
    {
      name: "theme-gallery",
      states: SELECTABLE,
      hooks: [
        "th-grid",
        "th-card",
        "th-fig",
        "th-fig-rail",
        "th-fig-side",
        "th-fig-sheet",
        "th-fig-dot",
        "th-fig-dot--on",
        "th-fig-row",
        "th-fig-row--on",
        "th-fig-line",
        "th-fig-line--h",
        "th-name",
        "th-sep",
        "th-tags",
      ],
    },
    {
      name: "theme-diagnosis",
      states: REST,
      hooks: [
        "prefs-theme-strip",
        "prefs-theme-strip-name",
        "tema-diagnosi",
        "tema-diagnosi-codice",
        "tema-diagnosi-dove",
        "tema-diagnosi-file",
        "tema-diagnosi-lista",
        "tema-diagnosi-perche",
        "tema-diagnosi-riga",
        "tema-diagnosi-riga--tema",
      ],
    },
  ],
};
