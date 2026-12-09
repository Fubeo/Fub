/** L'anatomia del pezzo `skin/drawers.css`. I cassetti: navigazione a sinistra, ispettore a destra. */
import { INTERACTIVE, REST, S, type PartAnatomy } from "./types";

export const DRAWERS: PartAnatomy = {
  part: "drawers",
  layer: "cornice",
  components: [
    // I due contenitori. `drawer-*-open` è lo stato «in sovrapposizione» che
    // la shell scrive su `#layout`, `peek-*` quello del cassetto chiuso che si
    // affaccia dal bordo; `files-panel` è il pannello dei file, che
    // qui serve a riconoscere le etichette di sezione, e `plain-list` (del
    // pezzo dell'albero) la lista che ne segue una.
    {
      name: "panel",
      states: REST,
      hooks: [
        "sidebar",
        "inspector-pane",
        "files-panel",
        "plain-list",
        "drawer-sidebar-open",
        "drawer-inspector-open",
        "peek-sidebar",
        "peek-inspector",
        "drawer-scrim",
        "views-bottom",
      ],
    },
    { name: "divider", states: [S("rest"), S("hover"), S("pressed"), S("focused")], hooks: ["layout-divider"] },
    // `search-results`, `search-exclusions` e `drop-into` sono di altri pezzi:
    // qui dicono soltanto quale titolo è l'esito della ricerca e quale è
    // bersaglio di un rilascio. `conflict-banner` e `sheet-notice` (di
    // `sheets`) dicono quale azione sta sul velo di un avviso.
    {
      name: "panel-title",
      states: [S("rest"), S("hover"), S("pressed"), S("focused"), S("dragging")],
      hooks: ["panel-title", "explorer-filter", "link-button", "danger", "clickable", "search-results", "search-exclusions", "drop-into", "conflict-banner", "sheet-notice"],
    },
    // Le azioni a icona del cassetto («filtra», «nuova nota», «ordina»; acceso
    // = `pressed`) e il conto di un'etichetta di sezione («Note 18»).
    {
      name: "panel-actions",
      states: [S("rest"), S("hover"), S("pressed"), S("focused"), S("disabled")],
      hooks: ["panel-title-actions", "icon-button", "panel-count"],
    },
    // La testa del pannello Note: il pozzetto degli spazi (l'acceso mostra
    // figura e nome, gli altri la figura), «Filtra le note» e «Nuovo…».
    {
      name: "space-strip",
      states: [S("rest"), S("hover"), S("selected"), S("focused")],
      hooks: ["files-head", "space-strip", "space-well", "thumb", "space-chip", "space-chip-icon", "space-chip-name", "space-title", "clickable"],
    },
    // Segnalibri e workspace: pannelli del cassetto con le righe della palette.
    {
      name: "drawer-list",
      states: [S("rest"), S("hover"), S("pressed"), S("selected"), S("focused")],
      hooks: ["bookmarks-panel", "workspaces-panel", "search-result", "palette-row", "palette-title", "palette-desc"],
    },
    // «Nuova nota di tipo» e «Scegli il tipo» (E5): il menu dei tipi, col
    // tassello dell'icona; `kit-popover` è del pezzo del kit.
    {
      name: "note-type-menu",
      layer: "cornice",
      states: [S("rest"), S("hover"), S("selected"), S("focused"), S("disabled")],
      hooks: ["kit-popover", "note-type-popover", "note-type-menu", "note-type-menu-head", "note-type-menu-list", "note-type-menu-item", "note-type-menu-tile", "note-type-menu-label", "note-type-menu-name", "note-type-menu-sub", "note-type-menu-foot"],
    },
    { name: "icon-picker", states: INTERACTIVE, hooks: ["icon-picker", "icon-picker-title", "icon-grid", "icon-grid--figures", "icon-none"] },
    {
      name: "declared-view",
      states: [S("rest"), S("selected"), S("focused")],
      hooks: ["views-status", "declared-view-panel", "box", "declared-view", "ui-stack", "ui-text", "views-modal"],
    },
    // Le viste dell'ispettore destro: Compiti, Tag, Ricerche salvate, Collegamenti.
    {
      name: "tasks-view",
      states: [S("rest"), S("hover"), S("pressed"), S("focused")],
      hooks: [
        "declared-view",
        "ui-section",
        "ui-children",
        "ui-stack",
        "ui-checkbox",
        "ui-field",
        "ui-field-label",
        "ui-badge",
        "ui-button",
        "ui-list",
        "ui-list-item",
        "ui-list-item-subtitle",
        "ui-tree-label",
        "intent-primary",
        "intent-danger",
      ],
    },
  ],
};
