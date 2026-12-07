/** L'anatomia del pezzo `skin/tab-switcher.css`. Lo scambiatore dei file aperti (T16). */
import { REST, SELECTABLE, type PartAnatomy } from "./types";

export const TAB_SWITCHER: PartAnatomy = {
  part: "tab-switcher",
  layer: "cornice",
  components: [
    { name: "pane-map", states: REST, hooks: ["ph-map", "on"] },
    {
      name: "tab-switcher",
      states: SELECTABLE,
      hooks: [
        "sw-veil",
        "sw-card",
        "sw-in",
        "sw-q",
        "sw-count",
        "sw-esc",
        "sw-cols",
        "sw-list",
        "sw-row",
        "sw-f",
        "sw-t",
        "sw-m",
        "sw-d",
        "sw-w",
        "sw-x",
        "sw-none",
        "sw-prev",
        "sw-page",
        "sw-emo",
        "sw-view",
        "sw-meta",
        "sw-foot",
        "sw-note",
      ],
    },
  ],
};
