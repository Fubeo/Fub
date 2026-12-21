// La mappa del foglio, area «vassoio» (T36): il vassoio comune sul foglio
// (`xlBarSpec` di `PLAN-ui/src/xlsx-bar.js`) con le sezioni Home, Inserisci,
// Formule, Dati, Revisione, Visualizza e la contestuale Tabella.
import { ALLINEAMENTO, DIMENSIONI, LARGHI, X, A, apri, clicCella } from "./comuni.mjs";

const V = `${A} .grid-surface .of-bar`;

export const PEZZI = [
  { id: "vassoio.barra", vista: "xl-aperto", prototipo: `${X} .of-bar`, app: V, proprieta: ["height", "padding", "gap", "background", "border", "border-radius", "box-shadow", ...ALLINEAMENTO] },
  { id: "vassoio.sezioni", vista: "xl-aperto", prototipo: `${X} .of-tabs`, app: `${V} .of-tabs`, proprieta: ["gap", ...ALLINEAMENTO] },
  { id: "vassoio.sezione-scelta", vista: "xl-aperto", prototipo: `${X} .of-tab[aria-selected="true"]`, app: `${V} .of-tab[aria-selected="true"]`, proprieta: ["height", "min-width", "padding", "border-radius", "font", "color"] },
  { id: "vassoio.ombra", vista: "xl-aperto", prototipo: `${X} .of-thumb`, app: `${V} .of-thumb`, proprieta: ["height", "border-radius", "background", "box-shadow", "opacity"] },
  // Nel riquadro del simulatore a 1280 restano in vista solo Formato numero,
  // Grassetto e Corsivo (il resto sta in «Altri comandi»): il bottone tipo è
  // Corsivo, e l'icona tipo quella di Annulla, sempre in vista a sinistra.
  { id: "vassoio.comando", vista: "xl-aperto", prototipo: `${X} .of-sec[data-sec="home"] [data-c="i"]`, app: `${V} .of-sec[data-sec="home"] [data-c="i"]`, proprieta: ["height", "min-width", "padding", "border-radius", "color"] },
  { id: "vassoio.comando-icona", vista: "xl-aperto", prototipo: `${X} .of-left [data-c="undo"] .ico`, app: `${V} .of-left [data-c="undo"] svg`, proprieta: [...DIMENSIONI, "color"] },
  { id: "vassoio.lettera", vista: "xl-aperto", prototipo: `${X} [data-c="b"]`, app: `${V} [data-c="b"]`, proprieta: ["height", "min-width", "font", "color"] },
  { id: "vassoio.valore", vista: "xl-aperto", prototipo: `${X} .of-f[data-c="fmt"]`, app: `${V} .of-f[data-c="fmt"]`, proprieta: ["width", "height", "padding", "border-radius", "font", "color", "background", "box-shadow"] },
  { id: "vassoio.separatore", vista: "xl-aperto", prototipo: `${X} .of-sec[data-sec="home"] > .gsep`, app: `${V} .of-sec[data-sec="home"] > .gsep`, proprieta: [...DIMENSIONI, "margin", "background"] },
  // Una voce spenta col suo motivo: Annulla, all'apertura, senza niente da
  // annullare. «Diminuisci decimali» a 1280 sta in «Altri comandi», e il
  // pezzo vuole una voce visibile.
  { id: "vassoio.spento", vista: "xl-aperto", prototipo: `${X} .of-left [data-c="undo"][aria-disabled="true"]`, app: `${V} .of-left [data-c="undo"][aria-disabled="true"]`, proprieta: ["color", "opacity", "cursor"] },
  { id: "vassoio.contesto", vista: "xl-tabella", prototipo: `${X} .of-tab[data-ctx]`, app: `${V} .of-tab[data-ctx]`, proprieta: ["height", "padding", "border-radius", "font", "color"] },
  // «Riga di intestazione», accesa in tutte e due: la tabella del banco
  // (`grid=conti-tabella`) ha la riga dei totali e quella del simulatore no,
  // e «Riga totale» sarebbe premuta solo nell'app.
  { id: "vassoio.contesto-comando", vista: "xl-tabella", prototipo: `${X} .of-sec[data-sec="table"] [data-c="t-head"]`, app: `${V} .of-sec[data-sec="table"] [data-c="t-head"]`, proprieta: ["height", "padding", "border-radius", "font", "color", "background"] },
];

/// «Comandi», in fondo alla parte destra (`vassoio/comandi.ts`): il
/// simulatore non lo ha, è la scelta D5 del piano che prima stava nel nastro.
export const DA_COPRIRE = [
  { id: "vassoio.comandi", prototipo: null, app: `${V} [data-c="commands"]`, perche: "il simulatore non ha il pulsante «Comandi»: è la scelta D5 del piano (pulsante più tavolozza), che prima stava nel nastro; veste di un `.gb` del vassoio come «Trova»" },
];

export const ANIMAZIONI = [
  {
    id: "vassoio.cambio-sezione",
    stati: LARGHI,
    prototipo: {
      // La stessa regola che manca al vassoio del simulatore e che la mappa
      // dei documenti aggiunge (`documenti/ufficio.mjs`): senza, `fit`
      // nasconde tutti i comandi e nessuno entra.
      prepara: async (page) => {
        await apri(page);
        await page.addStyleTag({ content: ".of-sec > [hidden] { display: none; }" });
        // Fuori dalla tabella, come la cella della scena: «Tabella» acceso.
        await clicCella(page, "B2");
      },
      gesto: (page) => page.evaluate((s) => document.querySelector(s).click(), `${X} .of-tab[data-sec="insert"]`),
    },
    app: { scena: "foglio-vassoio", gesto: (page) => page.click(`${V} .of-tab[data-sec="insert"]`) },
    elementi: [
      { id: "ombra", prototipo: `${X} .of-thumb`, app: `${V} .of-thumb`, proprieta: ["geometria", "opacity"] },
      // Lo stesso comando dalle due parti, «Tabella», il primo che entra
      // (ritardo 0: `gruppi * 22 + n * 5`, contando i comandi non nascosti,
      // spenti compresi). È spento quando la cella sta in una tabella: il
      // prototipo sceglie B2, sopra la tabella (righe 4-14), come la cella
      // della scena. Non il secondo: a 1280 px la barra dell'app è più
      // stretta di quella del simulatore e `fit` nasconde «Casella di
      // controllo», così dal secondo in poi i ritardi non sono più gli stessi.
      { id: "primo-comando", prototipo: `${X} .of-sec[data-sec="insert"] > [data-c="i-table"]`, app: `${V} .of-sec[data-sec="insert"] > [data-c="i-table"]`, proprieta: ["geometria", "opacity"] },
    ],
  },
];
