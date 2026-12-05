// La mappa dell'editor: la tipografia delle pagine di «Esporta in PDF».
// Un pezzo di `bench/conformita/mappa-editor.mjs`, che lo monta. Aggiunti dal
// controllo del 2026-11-28, parte 2.
//
// Le pagine non hanno la stessa nota dai due lati: il prototipo stampa la
// mostra di primavera (`.ph1`, `.pp`, `.pcall`, …, righe 1077-1131), l'app la
// nota della scena, «Sintassi di Fub», con la marcatura del documento
// (`.print-page`, `.print-body.markdown-rendered`). Si confrontano gli
// stessi tipi di blocco, il primo di ogni tipo nella prima pagina.
//
// I tipi che «Sintassi di Fub» non ha (ripiegabile, figura, formula, nota
// riportata, scheda, citazione) si leggono nella vista `esporta-pdf-pagine`,
// dove l'app stampa una nota fatta per loro con la resa vera del provider
// (`crates/fub-format-markdown/tests/ts_bench_print.rs`). In quella vista il
// selettore dell'app prende il primo blocco di ogni tipo in tutte le pagine.

export const PEZZI_ESPORTA_PAGINE = [
  {
    id: "esporta.pagina-titolo",
    vista: "esporta-pdf",
    prototipo: ".px-slot .ph1",
    app: ".export-slot .print-page > h1",
    proprieta: ["font", "color", "margin-top", "margin-left", "margin-right", "letter-spacing"],
  },
  // Lo spazio sotto il titolo: il prototipo lo dà al blocco (`.pt-h1`),
  // l'app al titolo.
  {
    id: "esporta.pagina-titolo-spazio",
    vista: "esporta-pdf",
    prototipo: ".px-slot .px-it.pt-h1",
    app: ".export-slot .print-page > h1",
    proprieta: ["margin-bottom"],
  },
  {
    id: "esporta.pagina-titolo2",
    vista: "esporta-pdf",
    prototipo: ".px-slot h2.ph",
    app: ".export-slot .print-body > h2",
    proprieta: ["font", "color", "letter-spacing"],
  },
  // Lo spazio intorno al titolo: il prototipo lo dà al blocco (`.pt-h2`),
  // l'app al titolo.
  {
    id: "esporta.pagina-titolo2-spazio",
    vista: "esporta-pdf",
    prototipo: ".px-slot .px-it.pt-h2",
    app: ".export-slot .print-body > h2",
    proprieta: ["margin-top", "margin-bottom"],
  },
  {
    id: "esporta.pagina-paragrafo",
    vista: "esporta-pdf",
    prototipo: ".px-slot .pp",
    app: ".export-slot .print-body > p",
    proprieta: ["font", "color", "text-align"],
  },
  {
    id: "esporta.pagina-collegamento",
    vista: "esporta-pdf",
    prototipo: ".px-slot .pp .lnk",
    app: ".export-slot .print-body a.wikilink",
    proprieta: ["color", "font-weight", "text-decoration-line"],
  },
  {
    id: "esporta.pagina-richiamo",
    vista: "esporta-pdf",
    prototipo: ".px-slot .pcall",
    app: ".export-slot .print-body .callout",
    proprieta: ["padding", "border", "border-radius", "background-color"],
  },
  {
    id: "esporta.pagina-richiamo-titolo",
    vista: "esporta-pdf",
    prototipo: ".px-slot .pcall-t",
    app: ".export-slot .print-body .callout-title",
    proprieta: ["font", "color", "margin-bottom", "letter-spacing"],
  },
  {
    id: "esporta.pagina-compito",
    vista: "esporta-pdf",
    prototipo: ".px-slot .ptask:not(.done)",
    app: ".export-slot .print-body li.task",
    proprieta: ["display", "gap", "font", "color"],
  },
  {
    id: "esporta.pagina-casella",
    vista: "esporta-pdf",
    prototipo: ".px-slot .ptask:not(.done) > i",
    app: ".export-slot .print-body li.task > input",
    proprieta: ["width", "height", "border", "border-radius", "background-color"],
  },
  {
    id: "esporta.pagina-tabella",
    vista: "esporta-pdf",
    prototipo: ".px-slot .pt-table .ptab",
    app: ".export-slot .print-body table",
    proprieta: ["font", "border-collapse", "font-variant-numeric"],
  },
  {
    id: "esporta.pagina-intestazione",
    vista: "esporta-pdf",
    prototipo: ".px-slot .pt-table .ptab th",
    app: ".export-slot .print-body table th",
    proprieta: ["padding", "border-bottom", "font-weight", "color", "background-color", "text-align", "white-space"],
  },
  {
    id: "esporta.pagina-cella",
    vista: "esporta-pdf",
    prototipo: ".px-slot .pt-table .ptab td",
    app: ".export-slot .print-body table td",
    proprieta: ["padding", "border-bottom", "color"],
  },
  // ── i blocchi della nota di `esporta-pdf-pagine` ─────────────────────────
  // Il ripiegabile aperto: il titolo a 650 dove comincia il testo; il corpo
  // rientrato col filo. Il prototipo ha un involucro (`.ptog-b`), l'app i
  // blocchi dopo il titolo: si legge il primo.
  {
    id: "esporta.pagina-ripiegabile",
    vista: "esporta-pdf-pagine",
    prototipo: ".px-slot .ptog-h",
    app: ".export-slot .print-body details.fub-details > summary",
    proprieta: ["font", "color", "margin-left", "padding-left"],
  },
  {
    id: "esporta.pagina-ripiegabile-corpo",
    vista: "esporta-pdf-pagine",
    prototipo: ".px-slot .ptog-b",
    app: ".export-slot .print-body details.fub-details > summary + *",
    proprieta: ["padding-left", "border-left", "margin-top", "color"],
  },
  {
    id: "esporta.pagina-didascalia",
    vista: "esporta-pdf-pagine",
    prototipo: ".px-slot .pimg figcaption",
    app: ".export-slot .print-body figure:not(.mermaid-diagram) > figcaption",
    proprieta: ["font", "color", "text-align", "padding-top"],
  },
  {
    id: "esporta.pagina-formula",
    vista: "esporta-pdf-pagine",
    prototipo: ".px-slot .pmath",
    app: ".export-slot .print-body .math-block",
    proprieta: ["text-align", "padding-top", "padding-bottom", "font-size"],
  },
  {
    id: "esporta.pagina-trasclusione",
    vista: "esporta-pdf-pagine",
    prototipo: ".px-slot .ptx",
    app: ".export-slot .print-body .embed[data-embed-page]:has(> .export-source)",
    proprieta: ["padding-left", "border-left", "font-size"],
  },
  {
    id: "esporta.pagina-trasclusione-fonte",
    vista: "esporta-pdf-pagine",
    prototipo: ".px-slot .ptx-s",
    app: ".export-slot .print-body .export-source",
    proprieta: ["font", "color", "margin-top"],
  },
  {
    id: "esporta.pagina-citazione",
    vista: "esporta-pdf-pagine",
    prototipo: ".px-slot .pq",
    app: ".export-slot .print-body blockquote",
    proprieta: ["padding", "border-left", "color", "font-style"],
  },
  // La scheda di una nota: il prototipo la stampa col riquadro (icona, nome,
  // descrizione), l'app col solo collegamento (`eccezioni-editor.json`).
  {
    id: "esporta.pagina-scheda",
    vista: "esporta-pdf-pagine",
    prototipo: ".px-slot .pcard",
    app: ".export-slot .print-body p:has(> a.wikilink:only-child)",
    proprieta: ["border", "border-radius", "padding"],
  },
];
