// Ciò che il controllo del 2026-11-28, parte 2 ha trovato da correggere
// nell'app: esporta in PDF (le pagine), blocchi Live e fogli stretti. Un
// blocco di `DA_COPRIRE` di `bench/conformita/mappa-editor.mjs`, che lo
// monta; la forma è quella scritta lì. Ogni differenza ha qui i suoi numeri;
// quelle corrette (le pagine stampate, i fogli stretti) se ne vanno di qui.

const C = "controllo del 2026-11-28 (parte 2)";

export const DA_COPRIRE_PARTE_2 = [
  // ── esporta in PDF: i tipi di blocco che la nota della scena non ha ─────
  // La scena `esporta-pdf` stampa «Sintassi di Fub», che non ha ripiegabili,
  // figure con didascalia, formule in blocco, trasclusioni né schede: l'app
  // li sa stampare (`src/export/content/`), il banco non li apre. Né basta
  // un'altra nota: la resa finta del banco (`plainHtml` di
  // `bench/fake-ipc-scenografia.ts`) non scrive ripiegabili, formule né
  // trasclusioni, che fa il kernel; una vista nuova aspetta che il banco le
  // sappia rendere (controllo del 2026-11-28, coder dei fogli stretti).
  {
    id: "esporta.pagina-ripiegabile",
    prototipo: ".px-slot .ptog-h",
    app: ".export-slot .print-body .fub-details",
    perche: `${C}: la nota della scena non ha un ripiegabile; il prototipo lo stampa aperto, titolo a 650 e corpo rientrato col filo`,
  },
  {
    id: "esporta.pagina-didascalia",
    prototipo: ".px-slot .pfig figcaption",
    app: ".export-slot .export-card-caption",
    perche: `${C}: la nota della scena non ha schede né figure; nel prototipo la didascalia è a 0,76 em, centrata, grigia`,
  },
  {
    id: "esporta.pagina-formula",
    prototipo: ".px-slot .pmath",
    app: ".export-slot .print-body .math-block",
    perche: `${C}: la nota della scena non ha una formula in blocco`,
  },
  {
    id: "esporta.pagina-trasclusione",
    prototipo: ".px-slot .ptx",
    app: ".export-slot .print-body .embed",
    perche: `${C}: la nota della scena non ha una trasclusione; nel prototipo è un filo a sinistra con la fonte sotto (\`.ptx-s\`)`,
  },
  {
    id: "esporta.pagina-scheda",
    prototipo: ".px-slot .pcard",
    app: ".export-slot .export-card-name",
    perche: `${C}: la nota della scena non ha la scheda di una nota`,
  },
  {
    id: "esporta.pagina-citazione",
    prototipo: ".px-slot .pq",
    app: ".export-slot .print-body blockquote",
    perche: `${C}: al contrario, la nota del prototipo non ha una citazione (il suo CSS sì, riga 1099): dal lato del prototipo non c'è un elemento da leggere`,
  },
];
