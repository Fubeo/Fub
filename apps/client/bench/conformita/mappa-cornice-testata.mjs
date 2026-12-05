// La mappa di conformità della testata del riquadro (`piano/cornice-finestra`, T9):
// la barra `.pane-head`, il chip del formato `.ph-chip`, il nome `.ph-name`,
// il numerino `.ph-count` e i pulsanti di destra `.ph-r`.
import { STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-testata");
export { STATI, TRADUZIONE, TRADUZIONI };

export const VISTE = {
  testata: {
    stati: TUTTI,
    prototipo: { prepara: async () => {} },
    app: { scena: "startup" },
  },
};

export const PEZZI = [
  {
    id: "testata.barra",
    vista: "testata",
    prototipo: ".pane[data-focus] > .pane-head",
    app: ".pane[data-focus] > .pane-head",
    proprieta: ["height", "display", "gap", "padding-left", "padding-right", "font-size", "color"],
  },
  {
    id: "testata.documento",
    vista: "testata",
    prototipo: ".pane[data-focus] .ph-doc",
    app: ".pane[data-focus] .ph-doc",
    proprieta: ["height", "padding-left", "padding-right", "border-radius", "gap"],
  },
  {
    id: "testata.chip",
    vista: "testata",
    prototipo: ".pane[data-focus] .ph-chip",
    app: ".pane[data-focus] .ph-chip",
    proprieta: ["height", "padding-left", "padding-right", "border-radius", "font-size", "font-weight", "color", "background-color"],
  },
  {
    id: "testata.nome",
    vista: "testata",
    prototipo: ".pane[data-focus] .ph-name",
    app: ".pane[data-focus] .ph-name",
    proprieta: ["font-weight", "color", "min-width"],
  },
  {
    id: "testata.conto",
    vista: "testata",
    prototipo: ".pane[data-focus] .ph-count",
    app: ".pane[data-focus] .ph-count",
    proprieta: ["height", "min-width", "padding-left", "padding-right", "border-radius", "background-color", "color", "font-size", "font-weight"],
  },
  {
    id: "testata.destra",
    vista: "testata",
    prototipo: ".pane[data-focus] .ph-r",
    app: ".pane[data-focus] .ph-r",
    proprieta: ["display", "gap"],
  },
];

export const DA_COPRIRE = [];
