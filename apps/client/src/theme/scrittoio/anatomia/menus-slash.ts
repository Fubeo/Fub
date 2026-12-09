/** L'anatomia del pezzo `skin/menus-slash.css`. Il menu «/» nel testo. */
import { S, type PartAnatomy } from "./types";

export const MENUS_SLASH: PartAnatomy = {
  part: "menus-slash",
  layer: "cornice",
  components: [
    {
      name: "slash-panel",
      layers: { "is-selected": "segno", "cm-editor": "contenuto" },
      states: [S("rest"), S("hover"), S("focused"), S("selected"), S("disabled")],
      hooks: ["cm-tooltip", "pane-editor", "cm-editor", "is-selected", "slash-panel", "slash-head", "slash-crumb", "slash-context", "slash-count", "slash-body", "slash-choices", "slash-top", "slash-tile", "slash-list", "slash-group-label", "slash-row", "slash-syntax-note", "slash-found", "slash-swatch", "slash-none", "slash-all", "kit-row-icon", "kit-tile-icon", "is-sheet"],
    },
    {
      name: "slash-detail",
      states: [S("rest")],
      hooks: ["slash-detail", "slash-thumb", "slash-thumb-icon", "slash-thumb-line", "slash-thumb-ink", "slash-thumb-accent", "slash-thumb-wash", "slash-thumb-tray", "slash-thumb-stroke", "slash-thumb-stroke-accent", "slash-thumb-check", "slash-thumb-text", "slash-thumb-formula", "slash-detail-text", "slash-description", "slash-syntax", "slash-tools", "has-tools"],
    },
    {
      name: "slash-step",
      states: [S("rest"), S("hover"), S("selected")],
      hooks: ["slash-step", "slash-step-cell", "slash-step-empty", "slash-step-field", "slash-step-grid", "slash-step-lead", "slash-step-list", "slash-step-row", "is-table", "is-color", "is-gallery", "is-diagram", "is-on", "is-empty"],
    },
  ],
};
