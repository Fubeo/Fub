// La mappa dell'editor: il menu di una proprietà della testata e i suoi
// editor aperti (la `.m` del prototipo dentro un `.pop`), con la pastiglia di
// una scelta. Aggiunti dal giro 4 (2026-11-28).
// Un pezzo di `bench/conformita/mappa-editor.mjs`, che lo monta.
import { ALLINEAMENTO } from "./comuni.mjs";

/// Il riquadro, le liste e le voci sono interfaccia (stanno sopra la pagina):
/// la traduzione dei token è quella di base. Lo Stato aperto ha la sua scelta
/// in vigore, «In corso» nel prototipo e «In viaggio» nell'app, tutte e due
/// arancio: la pastiglia si confronta su quella, che ha lo stesso colore.
export const PEZZI_PROPRIETA = [
  // ── lo Stato aperto (`propEditor`) ───────────────────────────────────────
  {
    id: "proprieta.editor",
    vista: "proprieta-stato",
    prototipo: ".pop:has(> .m)",
    app: ".kit-popover.cm-fub-prop-popover:has(> .cm-fub-prop-choices)",
    proprieta: ["min-width", "padding", "border", "border-radius", "box-shadow", "background", "font", "color"],
  },
  {
    id: "proprieta.editor-corpo",
    vista: "proprieta-stato",
    prototipo: ".pop .m",
    app: ".cm-fub-prop-choices",
    proprieta: ["display", "flex-direction", "padding", "font", "color"],
  },
  {
    id: "proprieta.editor-ricerca",
    vista: "proprieta-stato",
    prototipo: ".pop .m-s",
    app: ".cm-fub-prop-choices .cm-fub-prop-search",
    proprieta: ["padding", "gap", "border", "color", ...ALLINEAMENTO],
  },
  {
    id: "proprieta.editor-campo",
    vista: "proprieta-stato",
    prototipo: ".pop .m-s input",
    app: ".cm-fub-prop-choices .cm-fub-prop-search input",
    proprieta: ["padding", "border", "border-radius", "font", "color", "background"],
  },
  {
    id: "proprieta.editor-lista",
    vista: "proprieta-stato",
    prototipo: ".pop .m-l",
    app: ".cm-fub-prop-choices .cm-fub-prop-options",
    proprieta: ["display", "padding", "gap"],
  },
  {
    id: "proprieta.editor-gruppo",
    vista: "proprieta-stato",
    prototipo: ".pop .m-h",
    app: ".cm-fub-prop-choices .cm-fub-prop-group",
    proprieta: ["display", "padding", "gap", "border-radius", "font", "color"],
  },
  {
    id: "proprieta.editor-voce",
    vista: "proprieta-stato",
    prototipo: ".pop .m-l > .m-i[aria-checked=false]",
    app: ".cm-fub-prop-choices .kit-list-item:not(.cm-fub-prop-group):not([aria-selected=true])",
    proprieta: ["min-height", "height", "padding", "gap", "border-radius", "font", "color", "align-items"],
  },
  {
    id: "proprieta.editor-spunta",
    vista: "proprieta-stato",
    prototipo: ".pop .m-i[aria-checked=true]::after",
    app: ".cm-fub-prop-choices [aria-selected=true] .cm-fub-page-check",
    proprieta: ["width", "height", "background-color", "font-size", "line-height"],
  },
  {
    id: "proprieta.opzione",
    vista: "proprieta-stato",
    prototipo: ".pop .m-i[aria-checked=true] .opt",
    app: ".cm-fub-prop-choices [aria-selected=true] .cm-fub-prop-opt",
    proprieta: ["height", "padding", "gap", "border-radius", "font", "color", "background", "justify-self", ...ALLINEAMENTO],
  },
  {
    id: "proprieta.opzione-pallino",
    vista: "proprieta-stato",
    prototipo: ".pop .m-i[aria-checked=true] .opt::before",
    app: ".cm-fub-prop-choices [aria-selected=true] .cm-fub-prop-opt::before",
    proprieta: ["width", "height", "border-radius", "background-color", "opacity"],
  },
  {
    id: "proprieta.editor-piede",
    vista: "proprieta-stato",
    prototipo: ".pop .m-foot",
    app: ".cm-fub-prop-choices .cm-fub-prop-foot",
    proprieta: ["padding", "border", "font", "color"],
  },
  {
    id: "proprieta.editor-piede-figura",
    vista: "proprieta-stato",
    prototipo: ".pop .m-foot svg",
    app: ".cm-fub-prop-choices .cm-fub-prop-foot svg",
    proprieta: ["width", "height", "margin-right", "vertical-align", "color"],
  },
  {
    id: "proprieta.editor-evidenza",
    vista: "proprieta-stato",
    prototipo: ".pop .m-hl",
    app: ".cm-fub-prop-choices .kit-list-highlight",
    proprieta: ["height", "border-radius", "background-color"],
  },
  // ── il menu della proprietà, dal nome ────────────────────────────────────
  {
    id: "proprieta.menu",
    vista: "proprieta-menu",
    prototipo: ".pop:has(> .m)",
    app: ".kit-popover:has(> .cm-fub-prop-menu)",
    proprieta: ["min-width", "padding", "border", "border-radius", "box-shadow", "background", "font", "color"],
  },
  {
    id: "proprieta.menu-lista",
    vista: "proprieta-menu",
    prototipo: ".pop .m-l",
    app: ".cm-fub-prop-menu",
    proprieta: ["display", "padding", "gap"],
  },
  {
    id: "proprieta.menu-testa",
    vista: "proprieta-menu",
    prototipo: ".pop .m-h",
    app: ".cm-fub-prop-menu .cm-fub-prop-menu-head",
    proprieta: ["display", "padding", "border-radius", "font", "color", "opacity"],
  },
  {
    id: "proprieta.menu-voce",
    vista: "proprieta-menu",
    prototipo: ".pop .m-i[data-ix='0']",
    app: ".cm-fub-prop-menu .kit-list-item:nth-child(3)",
    proprieta: ["min-height", "padding", "gap", "border-radius", "font", "color", "align-items"],
  },
  {
    id: "proprieta.menu-figura",
    vista: "proprieta-menu",
    prototipo: ".pop .m-i[data-ix='0'] .ic svg",
    app: ".cm-fub-prop-menu .kit-list-item:nth-child(3) > svg",
    proprieta: ["width", "height", "color"],
  },
  {
    id: "proprieta.menu-nome",
    vista: "proprieta-menu",
    prototipo: ".pop .m-i[data-ix='1'] .lb",
    app: ".cm-fub-prop-menu .kit-list-item:nth-child(4) .cm-fub-prop-menu-label",
    proprieta: ["display", "font", "color"],
  },
  {
    id: "proprieta.menu-suggerimento",
    vista: "proprieta-menu",
    prototipo: ".pop .m-i[data-ix='1'] .lb small",
    app: ".cm-fub-prop-menu .kit-list-item:nth-child(4) .cm-fub-prop-menu-hint",
    proprieta: ["font", "color", "text-overflow", "white-space"],
  },
  {
    id: "proprieta.menu-freccia",
    vista: "proprieta-menu",
    prototipo: ".pop .m-i[data-ix='1'] > svg",
    app: ".cm-fub-prop-menu .cm-fub-prop-menu-more",
    proprieta: ["width", "height", "color"],
  },
  {
    id: "proprieta.menu-pericolo",
    vista: "proprieta-menu",
    prototipo: ".pop .m-i.danger",
    app: ".cm-fub-prop-menu [data-danger=true]",
    proprieta: ["color"],
  },
  {
    id: "proprieta.menu-evidenza",
    vista: "proprieta-menu",
    prototipo: ".pop .m-hl",
    app: ".cm-fub-prop-menu .kit-list-highlight",
    proprieta: ["border-radius", "background-color"],
  },
];
