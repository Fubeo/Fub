/** L'anatomia del pezzo `skin/fogli-stretti.css`. Il foglio stretto della cornice: i margini della pagina e la copertina, «Inserisci» ridotto al suo «+», la sbirciata larga quasi quanto il foglio. */
import { REST, INTERACTIVE, S, type PartAnatomy } from "./types";

export const FOGLI_STRETTI: PartAnatomy = {
  part: "fogli-stretti",
  layer: "cornice",
  components: [
    // La soglia di larghezza (`ui/width-steps.ts`): la pelle la legge sul contenitore.
    { name: "pane-width", states: REST, hooks: ["pane"] },
    // La colonna dell'editor nel foglio stretto: i margini della pagina in
    // Scrittura e in Lettura, la copertina che li segue, il titolo e le proprietà
    // sotto i 240 px.
    { name: "document-column", layer: "contenuto", layers: { "pane-editor": "cornice", "pane-preview": "cornice" }, states: [S("rest"), S("focused")], hooks: ["pane-editor", "pane-preview", "markdown-preview", "cm-content", "fub-note--wide", "cm-fub-page-cover", "cm-fub-page-title", "cm-fub-page-prop"] },
    { name: "format-bar", states: INTERACTIVE, hooks: ["format-bar-follow", "format-bar-insert", "format-bar-text"] },
    { name: "note-peek", states: INTERACTIVE, hooks: ["note-peek"] },
  ],
};
