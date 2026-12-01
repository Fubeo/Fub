/** L'anatomia del pezzo `skin/settings-gruppi.css`. I titoli dentro un gruppo lungo delle Impostazioni («Scrittura», «Cursore e righe»). */
import { S, type PartAnatomy } from "./types";

export const SETTINGS_GRUPPI: PartAnatomy = {
  part: "settings-gruppi",
  layer: "cornice",
  components: [{ name: "settings-subgroup", states: [S("rest")], hooks: ["settings-subgroup-title"] }],
};
