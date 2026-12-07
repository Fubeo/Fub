/** L'anatomia del pezzo `skin/xlsx.css`: barra formula, fogli, filtro e gallerie del foglio di calcolo (`piano/cornice-office`, T15). */
import { REST, S, SELECTABLE, type PartAnatomy } from "./types";

export const XLSX: PartAnatomy = {
  part: "xlsx",
  layer: "cornice",
  components: [
    {
      name: "xlsx-chrome",
      states: [S("rest"), S("hover"), S("pressed"), S("focused"), S("selected")],
      hooks: [
        "xl",
        "xl-fxb",
        "xl-box",
        "xl-sig",
        "xl-fxe",
        "xl-hint",
        "xl-ac",
        "xl-aco",
        "xl-fnl",
        "xl-err",
        "xl-hbar",
        "xl-filter",
        "xl-foot",
        "xl-sheets",
        "xl-st",
        "xl-dot",
        "xl-add",
        "xl-stats",
        "xl-zx",
        "xl-th",
        "xl-sthumb",
      ],
    },
    {
      name: "xlsx-galleries",
      states: SELECTABLE,
      hooks: [
        "xl-gal",
        "xl-gt",
        "xl-gg",
        "xl-gi",
        "xl-gs",
        "xl-gh",
        "xl-gb",
        "xl-fo",
        "xl-fos",
        "xl-sf",
        "xl-sy",
        "xl-sym",
      ],
    },
  ],
};
