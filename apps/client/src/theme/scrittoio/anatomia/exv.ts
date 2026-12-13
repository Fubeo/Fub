/** L'anatomia del pezzo `skin/exv.css` (la vista dei disegni di Excalidraw). */
import { INTERACTIVE, S, SELECTABLE, type PartAnatomy } from "./types";

export const EXV: PartAnatomy = {
  part: "exv",
  layer: "cornice",
  components: [
    {
      name: "exv",
      states: SELECTABLE,
      hooks: ["exv", "exv-body", "exv-stage", "exv-src", "svv-msg"],
    },
    // I tondi dei collegamenti sul disegno: `ob-miss` è quello verso una
    // nota che non c'è ancora, che si crea.
    {
      name: "exv-link",
      states: INTERACTIVE,
      hooks: ["exv-lk", "ob-miss"],
    },
    // La Modifica: la scelta, il passaggio, il riquadro di più oggetti, la
    // banda, i punti delle linee, l'aggancio e ciò che la gomma toglierà.
    {
      name: "exv-select",
      states: [S("rest"), S("hover")],
      hooks: ["exv-ov", "svv-sel", "svv-hov", "svv-box", "svv-band", "svv-h", "exv-pt", "exv-bind", "exv-gone"],
    },
    // La barra: fuori da Modifica tiene nascosti schede, preferiti e
    // Libreria; in Modifica cede il nome della scelta alle schede (`exv.css`,
    // come `svg-barra.css` 34–115 e 2500–2512 del simulatore).
    {
      name: "exv-bar",
      states: SELECTABLE,
      hooks: ["exv-bar", "svv-what", "grow", "gsep", "svv-split", "svv-cam", "svb-sep-a", "svb-cats", "svb-util", "svb-favbtn", "svb-sep", "svb-rib", "svb-lib-btn", "fb7-edit-banner", "fb7-library"],
    },
    // Il riquadro dello zoom (`svg.css` 71–79 del simulatore): adatta,
    // inquadra la scelta e le misure fisse.
    {
      name: "exv-zoom",
      states: INTERACTIVE,
      hooks: ["svz", "svz-r", "svz-p", "pdv-zp", "pdv-zf", "ico", "exv-zst", "exv-zsay", "exv-seg"],
    },
    // Livelli, Design e Cronologia nell'ispettore (`exv-side.ts`).
    {
      name: "exv-side",
      states: INTERACTIVE,
      hooks: [
        "exv-side",
        "svl",
        "svo",
        "svl-b",
        "svl-acts",
        "svl-say",
        "svd-head",
        "svd-sw",
        "svd-c",
        "svd-grid",
        "svd-f",
        "svd-step",
        "svd-note",
        "svd-bad",
        "svh",
        "svh-dot",
        "svh-fut",
        "sub",
        // Le classi dell'app che l'ispettore riusa: righe dell'albero, il
        // portatore delle icone, il passo numerico, il tondo del colore e
        // il vuoto; qui le veste solo sotto `.exv-side`.
        "tree-row",
        "row-name",
        "row-count",
        "ico",
        "setting-step",
        "setting-step-input",
        "pdk-c",
        "vuoto",
      ],
    },
    // Il disegno e il file sono ciò che il file dice: contenuto.
    {
      name: "exv-content",
      layer: "contenuto",
      states: [S("rest"), S("focused")],
      hooks: ["exv-pre", "exv-type", "exv-f-hand", "exv-f-sans", "exv-f-mono"],
    },
  ],
};
