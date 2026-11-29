/** L'anatomia del pezzo `skin/tabella.css`. La cornice della Tabella: lettere, numeri, selezione, riempimento; e le celle scelte del documento. */
import { SELECTABLE, type PartAnatomy } from "./types";

export const TABELLA: PartAnatomy = {
  part: "tabella",
  layer: "contenuto",
  components: [
    { name: "tabella-frame", layers: { "tb-corner": "cornice", "tb-letter": "cornice", "tb-rowhead": "cornice", "tb-adders": "cornice", "tb-add": "cornice", "tb-fill": "cornice", "tb-handle": "cornice", "tb-sel": "segno", "tb-act": "segno", "tb-cut": "segno", "is-multi": "segno", "is-selected": "segno", "is-active": "segno", "is-fill": "segno", "tb-drop": "segno", "is-moving-lines": "segno", "tb-input": "segno", "is-proposal": "segno" }, states: SELECTABLE, hooks: ["cm-editor", "cm-content", "cm-markdown-gap-lead", "cm-fub-placeholder", "tb-frame", "tb-grid", "tb-corner", "tb-letter", "tb-rowhead", "tb-cell", "tb-head", "tb-adders", "tb-add", "tb-fill", "tb-handle", "tb-sel", "tb-act", "tb-cut", "is-multi", "is-selected", "is-active", "is-fill", "tb-drop", "is-moving-lines", "tb-input", "is-proposal", "tb-content"] },
    { name: "tabella-document-cells", layers: { "is-cell-selected": "segno", "is-cell-cut": "segno" }, states: SELECTABLE, hooks: ["has-cell-selection", "is-cell-selected", "is-cell-cut"] },
  ],
};
