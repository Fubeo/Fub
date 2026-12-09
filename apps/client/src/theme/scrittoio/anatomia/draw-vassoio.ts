/** L'anatomia del pezzo `skin/draw-vassoio.css` (vassoio, zoom e avvisi del disegno). */
import { S, SELECTABLE, type PartAnatomy } from "./types";

export const DRAW_VASSOIO: PartAnatomy = {
  part: "draw-vassoio",
  layer: "cornice",
  components: [
    {
      name: "draw-vassoio",
      states: SELECTABLE,
      hooks: ["vector-notice", "vector-source", "vector-source-error", "vector-source-error-icon", "vector-surface", "vector-read", "of-btn", "draw-vassoio", "draw-vassoio-what", "draw-vassoio-cam", "draw-zoom-row", "draw-zoom-preset"],
    },
    // L'editor del testo nella Sorgente del disegno: foglio, margine dei
    // numeri e riga dell'errore, come `.svs` del simulatore.
    {
      name: "draw-source-editor",
      layer: "contenuto",
      layers: { "cm-gutters": "cornice", "cm-lineNumbers": "cornice", "cm-gutterElement": "cornice", "fub-src-error-line": "segno", "fub-src-error": "segno" },
      states: [S("rest"), S("focused")],
      hooks: ["cm-editor", "cm-scroller", "cm-content", "cm-line", "cm-gutters", "cm-lineNumbers", "cm-gutterElement", "fub-src-error-line", "fub-src-error"],
    },
  ],
};
