/** L'anatomia del pezzo `skin/motion.css`. Il moto dei componenti. */
import { INTERACTIVE, REST, S, SELECTABLE, type PartAnatomy } from "./types";

export const MOTION: PartAnatomy = {
  part: "motion",
  layer: "cornice",
  components: [
    { name: "context-menu", states: INTERACTIVE, hooks: ["context-menu", "menu-items", "menu-label", "menu-icon", "menu-glide", "menu-clipboard", "menu-clipboard-glide", "menu-quick"] },
    { name: "modal-palette", states: SELECTABLE, hooks: ["palette-box"] },
    { name: "editor-motion-surface", layers: { "cm-editor": "contenuto", "cm-scroller": "contenuto", "cm-content": "contenuto", "cm-line": "contenuto", "cm-selectionLayer": "segno", "cm-cursorLayer": "segno" }, states: [S("rest"), S("focused")], hooks: ["cm-editor", "pane-editor", "cm-scroller", "cm-content", "cm-line", "cm-selectionLayer", "cm-cursorLayer", "cm-gutters"] },
    { name: "sheet-ghost", states: REST, hooks: ["sheet-ghost"] },
    { name: "sheet-levitation", states: REST, hooks: ["pane", "pane-body", "lev-in", "lev-out", "lev-ghost"] },
  ],
};
