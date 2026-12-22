/** L'anatomia del pezzo `skin/calendario.css` (`piano/cornice-margine`, T6). */
import { REST, type PartAnatomy } from "./types";

export const CALENDARIO: PartAnatomy = {
  part: "calendario",
  layer: "cornice",
  components: [
    {
      name: "calendar",
      states: REST,
      hooks: [
        "cal",
        "cal-head",
        "cal-title",
        "grow",
        "cal-now",
        "cal-grid",
        "cal-row",
        "cal-dow",
        "cal-wk",
        "cal-day",
        "cal-notice",
        "cal-agenda",
        "sec",
        "tree-row",
        "row-name",
        "row-count",
        "late",
        "row-box",
        "box-b",
        "n",
        "ln",
        "tk",
      ],
    },
  ],
};
