/** L'anatomia del pezzo `skin/settings-temi.css` (`piano/cornice-impostazioni`, T2). */
import { REST, type PartAnatomy } from "./types";

export const SETTINGS_TEMI: PartAnatomy = {
  part: "settings-temi",
  layer: "cornice",
  components: [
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
