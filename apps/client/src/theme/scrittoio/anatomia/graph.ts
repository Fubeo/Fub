/** L'anatomia del pezzo `skin/graph.css` (grafo della cornice, T19). */
import { REST, S, type PartAnatomy } from "./types";

export const GRAPH: PartAnatomy = {
  part: "graph",
  layer: "cornice",
  components: [
    {
      name: "graph-tab",
      states: REST,
      hooks: ["tab-view", "tab-name"],
    },
    {
      name: "graph-bar",
      states: [S("rest"), S("hover"), S("pressed"), S("focused"), S("disabled")],
      hooks: ["graph", "gbar", "segm", "thumb", "grow", "gb", "gsep", "gfilter", "gdepth"],
    },
    {
      name: "graph-stage",
      states: [S("rest"), S("hover"), S("focused")],
      hooks: ["gbody", "gstage", "glegend", "gmeter", "gp-pill", "gp-t", "gp-n", "graph-state", "graph-status"],
    },
    {
      name: "graph-list",
      states: [S("rest"), S("hover"), S("pressed"), S("selected"), S("disabled")],
      hooks: [
        "graph-list",
        "graph-list-summary",
        "graph-list-items",
        "graph-list-open",
        "graph-list-empty",
        "graph-list-page",
        "graph-list-info",
        "graph-list-more",
      ],
    },
  ],
};
