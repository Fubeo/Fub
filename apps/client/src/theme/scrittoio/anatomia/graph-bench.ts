/** L'anatomia del pezzo `skin/graph-bench.css` (plancia «Modifica» del grafo, T11). */
import { REST, S, type PartAnatomy } from "./types";

export const GRAPH_BENCH: PartAnatomy = {
  part: "graph-bench",
  layer: "cornice",
  components: [
    {
      name: "graph-bench-head",
      states: REST,
      hooks: ["gbench", "gb-scroll", "deck-h", "deck-state", "deck-l", "gsub", "pad", "gnote"],
    },
    {
      name: "graph-bench-presets",
      states: [S("rest"), S("hover"), S("pressed"), S("selected")],
      hooks: ["pers", "pers-c", "styles", "style-c"],
    },
    {
      name: "graph-bench-knobs",
      states: [S("rest"), S("hover"), S("focused")],
      hooks: ["mains", "knob", "big", "knob-n", "knob-t", "knob-def", "knob-ends", "phase"],
    },
    {
      name: "graph-bench-sections",
      states: [S("rest"), S("hover")],
      hooks: ["adv", "adv-h", "adv-t", "twist", "adv-b", "gsec", "gsec-h", "gdot", "gsec-b", "togs", "setting-switch"],
    },
    {
      name: "graph-bench-tools",
      states: [S("rest"), S("hover"), S("pressed"), S("selected")],
      hooks: ["gsay", "tools", "tool-c", "segm", "wide3", "loads"],
    },
    {
      name: "graph-bench-time",
      states: [S("rest"), S("hover"), S("pressed"), S("disabled")],
      hooks: ["gb-time", "gb-foot", "grow", "gpulse", "gbtn", "icon", "ico", "wide", "unpin-n"],
    },
    {
      name: "graph-bench-card",
      states: REST,
      hooks: ["gcard", "gcard-t", "gcard-a"],
    },
  ],
};
