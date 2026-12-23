/** L'anatomia del pezzo `skin/pane-head.css`: la testata a riga unica del riquadro. */
import { S, type PartAnatomy } from "./types";

export const PANE_HEAD: PartAnatomy = {
  part: "pane-head",
  layer: "cornice",
  components: [
    {
      name: "pane-head",
      states: [S("rest"), S("focused")],
      hooks: [
        "pane",
        "pane-head",
        "ph-l",
        "ph-doc",
        "ph-fmt",
        "ph-chip",
        "ph-dir",
        "ph-name",
        "sheet-title",
        // Il campo del titolo che si rinomina sul posto.
        "sheet-title-edit",
        "ph-dirty",
        "ph-count",
        "ph-tabs",
        "ph-grab",
        "ph-r",
        "pane-standing",
        "pane-status-slot",
        "sheet-save",
        "mode-btn",
      ],
    },
  ],
};
