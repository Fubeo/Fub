/** L'anatomia del pezzo `skin/document-icon.css`. Il documento: il pannello dell'icona della pagina. */
import { S, type PartAnatomy } from "./types";

export const DOCUMENT_ICON: PartAnatomy = {
  part: "document-icon",
  layer: "contenuto",
  components: [
    // Il pannello dell'icona della pagina (`.ip` del prototipo): sta sopra il foglio.
    { name: "document-page-icon-picker", layer: "cornice", states: [S("rest"), S("hover"), S("selected"), S("focused"), S("disabled")], hooks: ["kit-popover", "cm-fub-icon-popover", "cm-fub-icon-picker", "cm-fub-icon-tabs", "cm-fub-icon-tablist", "cm-fub-icon-tabs-gap", "cm-fub-icon-search", "cm-fub-icon-grid", "cm-fub-icon-empty"] },
  ],
};
