/** L'anatomia del pezzo `skin/launcher.css`. Il lanciatore e i dialoghi. */
import { INTERACTIVE, REST, S, SELECTABLE, type PartAnatomy } from "./types";

export const LAUNCHER: PartAnatomy = {
  part: "launcher",
  layer: "cornice",
  components: [
    // Il velo e la scatola: lanciatore se ha un campo in testa, dialogo se no.
    // `shell-dialog`: la finestra di scelta o di domanda della shell (`ui/dialogs.ts`).
    { name: "modal-surface", states: REST, hooks: ["modale", "shell-dialog", "palette-box", "palette-heading"] },
    { name: "launcher-field", states: [S("rest"), S("focused")], hooks: ["palette-input"] },
    // Gli esiti: la riga scelta la dice `aria-selected`, il puntatore ha la sua.
    { name: "launcher-rows", states: SELECTABLE, hooks: ["palette-list", "palette-row", "palette-title", "palette-desc", "palette-scope", "palette-favorite", "palette-empty", "hit-occurrence", "docsearch-summary"] },
    { name: "command-form", states: [S("rest"), S("hover"), S("focused"), S("disabled")], hooks: ["palette-form", "palette-label", "palette-help", "palette-path", "palette-field", "palette-pick", "palette-props", "palette-props-row", "palette-props-remove", "palette-props-add", "palette-props-raw"] },
    // «Esporta…»: gli interruttori del formato e, a cose fatte, ciò che non è passato.
    { name: "export-form", states: [S("rest"), S("focused")], hooks: ["vault-export-options", "vault-export-option", "vault-export-result", "vault-export-summary", "vault-export-notes", "vault-export-note"] },
    // «Importa note…»: la sorgente, poi il piano e l'esito con ciò che non passa.
    { name: "import-form", states: [S("rest"), S("focused"), S("dragging")], hooks: ["note-import", "note-import-fields", "note-import-file", "note-import-file-name", "note-import-status", "note-import-plan", "note-import-plan-title", "note-import-tally", "note-import-docs", "note-import-doc", "note-import-more", "note-import-losses", "note-import-loss", "note-import-info", "note-import-remote", "note-import-token", "note-import-token-state", "note-import-token-row"] },
    { name: "command-plan", states: REST, hooks: ["palette-summary", "palette-plan-caption", "palette-plan", "palette-error"] },
    { name: "dialog-actions", states: INTERACTIVE, hooks: ["palette-actions", "primary", "danger"] },
    { name: "compare", states: REST, hooks: ["compare-box", "compare-lines", "compare-line"] },
    // Il lanciatore unificato (`shells/scrittoio/launcher/`): velo e superficie,
    // testa col campo, fila dei modi, esiti coi titoli dei gruppi, frase del
    // vuoto, anteprima della riga attiva (il foglio di una nota, il quadro di
    // ciò che non lo è), piede coi controlli di chi tocca (solo al telefono).
    { name: "unified-surface", states: REST, hooks: ["launcher-veil", "launcher"] },
    { name: "unified-head", states: [S("rest"), S("focused")], hooks: ["launcher-head", "launcher-lens", "launcher-input", "launcher-wait"] },
    // «Esc» in fondo al campo: chiude anche col puntatore.
    { name: "unified-close", states: [S("rest"), S("hover")], hooks: ["launcher-close"] },
    { name: "unified-modes", states: SELECTABLE, hooks: ["launcher-modes", "launcher-mode", "launcher-mode-tile"] },
    { name: "unified-rows", states: SELECTABLE, hooks: ["launcher-list", "launcher-highlight", "launcher-group", "launcher-row", "launcher-row-icon", "launcher-row-title", "launcher-row-where", "launcher-row-meta", "launcher-note", "launcher-note-key"] },
    { name: "unified-preview", states: REST, hooks: ["launcher-preview", "launcher-preview-sheet", "launcher-preview-page", "launcher-preview-meta", "launcher-preview-fact", "launcher-preview-note", "launcher-preview-card", "launcher-preview-tile", "launcher-preview-title", "launcher-preview-text", "launcher-preview-key"] },
    { name: "unified-foot", states: REST, hooks: ["launcher-foot"] },
    { name: "unified-panel", states: INTERACTIVE, hooks: ["launcher-panel"] },
    {
      name: "launcher-workspaces",
      states: REST,
      hooks: ["wsv-cur", "wsv-card", "wsv-map", "wsv-p", "wsv-h", "wsv-f", "wsv-n", "wsv-0", "wsv-more", "wsv-l", "s"],
    },
  ],
};
