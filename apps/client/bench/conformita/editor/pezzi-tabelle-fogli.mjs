// La mappa dell'editor: la tabella Markdown coi gesti del foglio e la scheda
// del foglio nella nota, aggiunte dal controllo del 2026-11-28 (la tabella a
// riposo sta in `pezzi-formula-tabella-testata.mjs`).
// Un pezzo di `bench/conformita/mappa-editor.mjs`, che lo monta.
const FILO_BASSO = ["border-bottom-width", "border-bottom-style", "border-bottom-color"];
const FILO_DESTRO = ["border-right-width", "border-right-style", "border-right-color"];

export const PEZZI_TABELLE_FOGLI = [
  // ── la tabella a riposo: scatola, angolo, passaggi ──────────────────────
  {
    id: "tabella.cornice",
    vista: "tabella",
    contesto: "documento",
    prototipo: "#tb-grid",
    app: ".tb-frame",
    proprieta: ["margin", "padding"],
  },
  {
    id: "tabella.scatola",
    vista: "tabella",
    contesto: "documento",
    prototipo: "#tb-grid .gr-box",
    app: ".tb-grid",
    proprieta: ["border", "border-radius", "box-shadow", "background"],
  },
  {
    id: "tabella.angolo",
    vista: "tabella",
    contesto: "documento",
    prototipo: ".tg .gr tr:first-child td:first-child",
    app: '.tb-grid .tb-cell.tb-head[data-col="0"]',
    proprieta: ["border-top-left-radius", "background"],
  },
  {
    id: "tabella.lettera-passaggio",
    vista: "tabella",
    contesto: "documento",
    prototipo: ".gr-let span:not(.on)",
    app: ".tb-grid .tb-letter:not(.is-selected)",
    gesto: { tipo: "hover", prototipo: ".gr-let span:not(.on)", app: ".tb-grid .tb-letter:not(.is-selected)" },
    proprieta: ["color"],
  },
  // Il fondo del passaggio l'app lo dipinge sul suo `::before`, rientrato.
  {
    id: "tabella.lettera-passaggio-fondo",
    vista: "tabella",
    contesto: "documento",
    prototipo: ".gr-let span:not(.on)",
    app: ".tb-grid .tb-letter:not(.is-selected)::before",
    gesto: { tipo: "hover", prototipo: ".gr-let span:not(.on)", app: ".tb-grid .tb-letter:not(.is-selected)" },
    proprieta: ["background", "border-radius"],
  },
  {
    id: "tabella.numero-passaggio",
    vista: "tabella",
    contesto: "documento",
    prototipo: ".gr-num span:not(.on)",
    app: ".tb-grid .tb-rowhead:not(.is-selected)",
    gesto: { tipo: "hover", prototipo: ".gr-num span:not(.on)", app: ".tb-grid .tb-rowhead:not(.is-selected)" },
    proprieta: ["color"],
  },
  // Il fondo del passaggio l'app lo dipinge sul suo `::before`, rientrato.
  {
    id: "tabella.numero-passaggio-fondo",
    vista: "tabella",
    contesto: "documento",
    prototipo: ".gr-num span:not(.on)",
    app: ".tb-grid .tb-rowhead:not(.is-selected)::before",
    gesto: { tipo: "hover", prototipo: ".gr-num span:not(.on)", app: ".tb-grid .tb-rowhead:not(.is-selected)" },
    proprieta: ["background", "border-radius"],
  },
  {
    id: "tabella.aggiungi-passaggio",
    vista: "tabella",
    contesto: "documento",
    prototipo: ".tg-add.row",
    app: '.tb-add[data-add="row"]',
    gesto: { tipo: "hover", prototipo: ".tg-add.row", app: '.tb-add[data-add="row"]' },
    proprieta: ["color", "background", "opacity"],
  },
  {
    id: "tabella.riempi-passaggio",
    vista: "tabella",
    contesto: "documento",
    prototipo: ".tg-sel .tg-fill",
    app: ".tb-grid .tb-fill",
    gesto: { tipo: "hover", prototipo: ".tg-sel .tg-fill", app: ".tb-grid .tb-fill" },
    proprieta: ["transform", "box-shadow", "background"],
  },
  // ── più celle scelte ────────────────────────────────────────────────────
  {
    id: "tabella.scelta-multipla",
    vista: "tabella-multipla",
    contesto: "documento",
    prototipo: ".tg-sel.multi",
    app: ".tb-grid .tb-sel.is-multi",
    proprieta: ["border", "border-radius", "box-shadow", "background"],
  },
  {
    id: "tabella.attiva",
    vista: "tabella-multipla",
    contesto: "documento",
    prototipo: ".tg-act",
    app: ".tb-grid .tb-act",
    proprieta: ["border", "border-radius", "box-shadow", "background"],
  },
  {
    id: "tabella.cella-scelta",
    vista: "tabella-multipla",
    contesto: "documento",
    prototipo: ".tg .gr td.sel:not(.act)",
    app: ".tb-grid .tb-cell.is-selected:not(.is-active)",
    proprieta: ["color", "background"],
  },
  {
    id: "tabella.cella-attiva",
    vista: "tabella-multipla",
    contesto: "documento",
    prototipo: ".tg .gr td.act",
    app: ".tb-grid .tb-cell.is-active",
    proprieta: ["color", "background"],
  },
  // ── le celle tagliate ───────────────────────────────────────────────────
  {
    id: "tabella.taglio",
    vista: "tabella-taglio",
    contesto: "documento",
    prototipo: ".tg-cut",
    app: ".tb-grid .tb-cut",
    proprieta: ["border", "border-radius", "box-shadow", "background", "z-index", "pointer-events"],
  },
  // ── una cella in modifica ───────────────────────────────────────────────
  {
    id: "tabella.modifica",
    vista: "tabella-modifica",
    contesto: "documento",
    prototipo: ".gr-edit",
    app: ".tb-grid .tb-input",
    proprieta: ["padding", "border", "border-radius", "font", "color", "background"],
  },
  {
    id: "tabella.modifica-cella",
    vista: "tabella-modifica",
    contesto: "documento",
    prototipo: ".tg .gr td.act",
    app: ".tb-grid .tb-cell.is-active",
    proprieta: ["box-shadow", "background"],
  },
  // ── il foglio nella nota (T43): la scheda attiva ────────────────────────
  // Le celle sono elementi (`.grid-cell`) con la formattazione del file:
  // delle celle si leggono misure, fili e fondo, non i caratteri, che sono
  // quelli che il file dà.
  {
    id: "foglio.scheda",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active",
    app: '.live-card[data-card-active="true"]',
    proprieta: ["padding", "border", "border-radius", "box-shadow", "background"],
  },
  {
    id: "foglio.testata",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active .scard-h",
    app: '.live-card[data-card-active="true"] .live-card-head',
    proprieta: ["height", "padding", "gap", ...FILO_BASSO, "font", "color", "background"],
  },
  {
    id: "foglio.testata-titolo",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active .scard-h > span:not(.esc):not(.sp)",
    app: '.live-card[data-card-active="true"] .live-card-title',
    proprieta: ["font", "color"],
  },
  {
    id: "foglio.testata-nome",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active .scard-h b",
    app: '.live-card[data-card-active="true"] .live-card-name',
    proprieta: ["font", "color"],
  },
  {
    id: "foglio.testata-esc",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active .scard-h .esc",
    app: '.live-card[data-card-active="true"] .live-card-escape',
    proprieta: ["font", "color"],
  },
  {
    id: "foglio.testata-tasto",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active .scard-h .esc kbd",
    app: '.live-card[data-card-active="true"] .live-card-escape kbd',
    proprieta: ["padding", "border", "border-radius", "box-shadow", "font", "color", "background"],
  },
  {
    id: "foglio.testata-pulsante",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active .scard-h button",
    app: '.live-card[data-card-active="true"] .live-card-open',
    proprieta: ["height", "padding", "gap", "border-radius", "font", "color", "background"],
  },
  {
    id: "foglio.corpo",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active .scard-b",
    app: '.live-card[data-card-active="true"] .live-card-body',
    proprieta: ["padding", "background"],
  },
  {
    id: "foglio.numero-riga",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active .gr-num span",
    app: '.live-card[data-card-active="true"] .grid-row-header:not(.selected)',
    proprieta: ["width", "font-size", "color", "background"],
  },
  {
    id: "foglio.cella",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active .gr tr:nth-child(3) td:nth-child(2)",
    app: '.live-card[data-card-active="true"] .grid-cell:not(.selected):not(.merged)',
    proprieta: ["height", ...FILO_BASSO, ...FILO_DESTRO, "background"],
  },
  // Il testo di una cella senza formattazione del file: la B3 del prototipo
  // (un numero) e la B2 della scena («800»), la prima cella semplice.
  {
    id: "foglio.cella-testo",
    vista: "foglio-nella-nota",
    contesto: "documento",
    prototipo: ".scard.active .gr tr:nth-child(3) td:nth-child(2)",
    app: '.live-card[data-card-active="true"] .grid-cell[data-row="1"][data-column="1"]',
    proprieta: ["padding-left", "padding-right", "font", "color"],
  },
  // ── la tabella a metà gesto ─────────────────────────────────────────────
  // Le celle che la maniglia riempirà, col tasto ancora giù.
  {
    id: "tabella.riempi-anteprima",
    vista: "tabella-riempimento",
    contesto: "documento",
    prototipo: "#tb-grid .gr td.fillp",
    app: ".tb-grid .tb-cell.is-fill",
    proprieta: ["background", "box-shadow"],
  },
  // La copia di una cella tolta, al primo istante dello svanire.
  {
    id: "tabella.fantasma",
    vista: "tabella-cella-tolta",
    contesto: "documento",
    prototipo: ".tg-ghost",
    app: ".tb-frame > .tb-cell[inert]",
    proprieta: ["padding", "display", "align-items", "white-space", "overflow", "font", "color", "opacity", "z-index"],
  },
  // ── il foglio nella nota: i ruoli delle celle ───────────────────────────
  // `editors/grid/card-roles.ts`: intestazione e totale vengono da una
  // tabella del file (la scena ha i conti come tabella), numero, formula ed
  // errore dal valore e da ciò che la cella contiene. Si leggono celle fuori
  // dalla selezione, come `foglio.cella`.
  {
    id: "foglio.intestazione",
    vista: "foglio-ruoli",
    contesto: "documento",
    prototipo: ".scard.active .gr td.hd:not(.sel):not(.act)",
    app: '.live-card[data-card-active="true"] .grid-cell.cell-header:not(.selected)',
    proprieta: ["font-weight", "color", "background-color"],
  },
  {
    id: "foglio.numero",
    vista: "foglio-ruoli",
    contesto: "documento",
    prototipo: ".scard.active .gr td.num:not(.sel):not(.act)",
    app: '.live-card[data-card-active="true"] .grid-cell.cell-number:not(.selected)',
    proprieta: ["text-align", "font-variant-numeric"],
  },
  {
    id: "foglio.totale",
    vista: "foglio-ruoli",
    contesto: "documento",
    prototipo: ".scard.active .gr td.tot:not(.sel):not(.act)",
    app: '.live-card[data-card-active="true"] .grid-cell.cell-total:not(.selected)',
    proprieta: ["font-weight", "border-top-width", "border-top-style", "border-top-color"],
  },
  {
    id: "foglio.formula",
    vista: "foglio-ruoli",
    contesto: "documento",
    prototipo: ".scard.active .gr td.fx:not(.sel):not(.act)::after",
    app: '.live-card[data-card-active="true"] .grid-cell.cell-formula:not(.selected)::after',
    proprieta: ["position", "top", "right", "width", "height", "border", "opacity"],
  },
  {
    id: "foglio.errore",
    vista: "foglio-ruoli",
    contesto: "documento",
    prototipo: ".scard.active .gr td.err:not(.sel):not(.act)",
    app: '.live-card[data-card-active="true"] .grid-cell.cell-error:not(.selected)',
    proprieta: ["color"],
  },
];
