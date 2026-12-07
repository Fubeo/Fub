/** L'anatomia del pezzo `skin/graph-vicini.css` (grafo locale nella barra destra, T16). */
import { REST, S, type PartAnatomy } from "./types";

export const GRAPH_VICINI: PartAnatomy = {
  part: "graph-vicini",
  layer: "cornice",
  components: [
    {
      name: "graph-local-controls",
      states: [S("rest"), S("hover"), S("pressed")],
      hooks: ["lgv", "lgv-ctl", "lgv-r", "segm", "lgv-dir"],
    },
    {
      name: "graph-local-stage",
      states: [S("rest"), S("hover"), S("focused"), S("pressed")],
      hooks: ["lgv-stage", "lgv-svg", "lgv-rings", "lgv-e", "lgv-n", "lgv-d", "lgv-c", "lgv-h", "lgv-l", "on", "lgv-lc", "lgv-lt"],
    },
    {
      name: "graph-local-foot",
      states: [S("rest"), S("hover"), S("pressed")],
      hooks: ["lgv-foot", "lgv-say", "lgv-nw", "lgv-go", "lgv-show"],
    },
    {
      name: "graph-local-metro",
      states: REST,
      hooks: ["lgv-path", "lgv-ph", "lgv-x", "lgv-metro", "lgv-st", "lgv-dot", "end", "lgv-t", "here", "lgv-hop"],
    },
  ],
};
