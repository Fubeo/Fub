// Ciò che il controllo del 2026-11-28, parte 2 ha trovato da correggere
// nell'app: esporta in PDF (le pagine), blocchi Live e fogli stretti. Un
// blocco di `DA_COPRIRE` di `bench/conformita/mappa-editor.mjs`, che lo
// monta; la forma è quella scritta lì. In questo giro non si corregge niente
// nell'app: ogni differenza ha qui i suoi numeri.

const C = "controllo del 2026-11-28 (parte 2)";

export const DA_COPRIRE_PARTE_2 = [
  // ── esporta in PDF: le differenze misurate sulla pagina ──────────────────
  {
    id: "esporta.pagina-titolo",
    proprieta: ["font-size","line-height","letter-spacing","margin-top","margin-bottom"],
    perche: `${C}: il titolo della pagina stampata. Prototipo → app: font-size: 29.90px → 26.50px; line-height: 33.49px → 38.43px; letter-spacing: -0.44px → normal; margin-top, margin-bottom: 0px → 17.75px`,
  },
  {
    id: "esporta.pagina-titolo2",
    proprieta: ["font-weight","line-height"],
    perche: `${C}: il titolo di sezione stampato. Prototipo → app: font-weight: 650 → 600; line-height: 25.76px → 27.03px`,
  },
  {
    id: "esporta.pagina-titolo2-spazio",
    proprieta: ["margin-top","margin-bottom"],
    perche: `${C}: lo spazio attorno al titolo di sezione: nel prototipo sta sul blocco che lo contiene, nell'app il titolo non ne ha. Prototipo → app: margin-top: 22px → 0px; margin-bottom: 7.33px → 0px`,
  },
  {
    id: "esporta.pagina-richiamo",
    proprieta: ["padding-top","padding-right","padding-bottom","padding-left","border-top-width","border-top-style","border-top-color","border-right-width","border-right-style","border-right-color","border-bottom-width","border-bottom-style","border-bottom-color","border-left-width","border-left-color","border-top-left-radius","border-top-right-radius","border-bottom-right-radius","border-bottom-left-radius"],
    perche: `${C}: il richiamo stampato: nel prototipo un filo verde a sinistra, nell'app una cornice grigia con l'icona nel margine. Prototipo → app: padding-top: 10.26px → 12px; padding-right: 13.93px → 20px; padding-bottom: 11px → 12px; padding-left: 13.93px → 44px; border-top-width, border-right-width, border-bottom-width: 0px → 1px; border-top-style, border-right-style, border-bottom-style: none → solid; border-top-color, border-right-color, border-bottom-color: none → rgb(213, 222, 216); border-left-width: 3px → 1px; border-left-color: rgb(0, 110, 70) → rgb(213, 222, 216); border-top-left-radius, border-top-right-radius, border-bottom-right-radius, border-bottom-left-radius: 7.33px → 8px`,
  },
  {
    id: "esporta.pagina-richiamo-titolo",
    proprieta: ["font-size","font-weight","line-height","letter-spacing","color","margin-bottom"],
    perche: `${C}: il titolo del richiamo stampato. Prototipo → app: font-size: 12.32px → 14px; font-weight: 650 → 600; line-height: 16.01px → 21.7px; letter-spacing: 0.12px → normal; color: rgb(0, 110, 70) → rgb(15, 26, 20); margin-bottom: 2.46px → 0px`,
  },
  {
    id: "esporta.pagina-compito",
    proprieta: ["display","row-gap","column-gap"],
    perche: `${C}: il compito stampato: nel prototipo una riga flessibile con la casella, nell'app un elemento d'elenco. Prototipo → app: display: flex → list-item; row-gap, column-gap: 9.09px → normal`,
  },
  {
    id: "esporta.pagina-casella",
    proprieta: ["width","height","border-top-color","border-right-color","border-bottom-color","border-left-color","background-color"],
    perche: `${C}: la casella del compito stampato. Prototipo → app: width, height: 13.92px → 16px; border-top-color, border-right-color, border-bottom-color, border-left-color: rgb(93, 105, 98) → rgb(126, 138, 130) (giorno 1280, giorno 700); rgb(93, 105, 98) → rgb(113, 126, 118) (notte 1280, notte 700); background-color: rgba(0, 0, 0, 0) → rgb(255, 255, 255) (giorno 1280, giorno 700); rgba(0, 0, 0, 0) → rgb(30, 41, 35) (notte 1280, notte 700)`,
  },
  {
    id: "esporta.pagina-tabella",
    proprieta: ["font-size","line-height","border-collapse"],
    perche: `${C}: la tabella stampata. Prototipo → app: font-size: 12.61px → 11.00px; line-height: 17.65px → 15.40px; border-collapse: collapse → separate`,
  },
  {
    id: "esporta.pagina-intestazione",
    proprieta: ["padding-top","padding-right","padding-bottom","padding-left","font-weight","text-align"],
    perche: `${C}: l'intestazione della tabella stampata. Prototipo → app: padding-top, padding-bottom: 5.67px → 0px; padding-right, padding-left: 8.82px → 12px; font-weight: 650 → 600; text-align: left → start`,
  },
  {
    id: "esporta.pagina-cella",
    proprieta: ["padding-top","padding-right","padding-bottom","padding-left"],
    perche: `${C}: la cella della tabella stampata. Prototipo → app: padding-top, padding-bottom: 5.04px → 0px; padding-right, padding-left: 8.82px → 12px`,
  },
  // ── esporta in PDF: i tipi di blocco che la nota della scena non ha ─────
  // La scena `esporta-pdf` stampa «Sintassi di Fub», che non ha ripiegabili,
  // figure con didascalia, formule in blocco, trasclusioni né schede: l'app
  // li sa stampare (`src/export/content/`), il banco non li apre.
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
  // ── blocchi Live: ciò che il banco non apre ancora ──────────────────────
  {
    id: "live.scheda-nota",
    prototipo: ".card",
    app: ".cm-fub-note-card",
    perche: `${C}: la scheda di una nota (un paragrafo che è solo il collegamento a una nota) c'è nell'app (\`link-card.ts\`), ma nessuna scena del banco la mostra; aggiungerla vuole le foto del runner`,
  },
  {
    id: "live.scheda-nota-titolo",
    prototipo: ".card-t",
    app: ".cm-fub-note-card-title",
    perche: `${C}: come la scheda della nota; nel prototipo il titolo è 600 16 px/1.3 col carattere di lettura`,
  },
  {
    id: "live.scheda-nota-copertina",
    prototipo: ".card-img",
    app: ".cm-fub-note-card-cover",
    perche: `${C}: come la scheda della nota; nel prototipo la copertina è larga 132 px`,
  },
  {
    id: "live.scadenza",
    prototipo: ".due:not(.soon)",
    app: ".pane.focus .cm-fub-due:not(.cm-fub-due-near)",
    perche: `${C}: la scadenza lontana (grigia): la scena dei promemoria ha solo una scadenza vicina`,
  },
  {
    id: "live.persona",
    prototipo: ".pill-in.at",
    app: ".pane.focus .cm-fub-person",
    perche: `${C}: la persona in riga (@): nessuna scena della Live la mostra`,
  },
  {
    id: "live.ripiegabile-corpo",
    prototipo: ".toggle-b",
    app: ".pane.focus .cm-fub-details-body",
    perche: `${C}: il prototipo ha il ripiegabile chiuso in ogni passo: il corpo non è visibile dal suo lato`,
  },
  // ── fogli stretti: le differenze misurate ───────────────────────────────
  {
    id: "foglio.pagina",
    proprieta: ["padding-left","padding-right"],
    perche: `${C}: i margini della pagina nel foglio stretto: il prototipo tiene 60 e 24 px (\`cornice-embed.css\`), l'app li stringe a 104/96 a 620, 40/20 a 540 e 18 sotto. Prototipo → app: padding-left: 60px → 104px (620); 60px → 40px (540); 60px → 18px (400, 340); padding-right: 24px → 96px (620); 24px → 20px (540); 24px → 18px (400, 340)`,
  },
  {
    id: "foglio.inserisci",
    proprieta: ["width","padding-left","padding-right"],
    perche: `${C}: «Inserisci» nel foglio stretto: il prototipo lo riduce all'icona, l'app tiene la parola. Prototipo → app: width: 85.35px → 83.64px (620); 28px → 83.64px (540, 400, 340); padding-left: 6px → 8px (540, 400, 340); padding-right: 6px → 10px (540, 400, 340)`,
  },
  {
    id: "foglio.copertina",
    proprieta: ["margin-left", "margin-right"],
    perche: `${C}: la copertina segue i margini della pagina, dai due lati (misurata con \`--attese\`, il pezzo aspetta #421). Prototipo → app: margin-left: -60px → -104px (620); -60px → -40px (540); -60px → -18px (400, 340); margin-right: -24px → -96px (620); -24px → -20px (540); -24px → -18px (400, 340)`,
  },
  // ── fogli stretti: ciò che non si legge come stile ──────────────────────
  {
    id: "foglio.gruppi-barra",
    prototipo: ".fbar > .fg",
    app: ".pane.focus .format-bar > .format-bar-group",
    perche: `${C}: nel foglio stretto il prototipo toglie il primo gruppo (annulla e ripeti) a 400 px e sotto, e il quarto a 340 e sotto (\`cornice-embed.css\`), senza un menu «Altro»; l'app tiene sempre annulla e ripeti e toglie i gruppi da destra: a 340 restano annulla e ripeti, lo stile del blocco, «Altro» e «Inserisci». Un gruppo nascosto non ha stili da leggere: si confronta guardando quali restano`,
  },
  {
    id: "foglio.sbirciata",
    prototipo: ".peek",
    app: ".note-peek",
    perche: `${C}: nel foglio sotto i 620 px la sbirciata del prototipo prende tutto il foglio meno 40 px; l'app ha \`.note-peek\`, ma nessuna scena del banco la apre`,
  },
];
