// La mappa del foglio, area «vassoio» (T36): il vassoio comune sul foglio
// (`xlBarSpec` di `PLAN-ui/src/xlsx-bar.js`) con le sezioni Home, Inserisci,
// Formule, Dati, Revisione, Visualizza e la contestuale Tabella. Nell'app il
// vassoio del foglio arriva con T36, dietro la bandiera `foglio=vassoio`
// delle scene: fino ad allora la scena mostra il nastro di oggi e i pezzi
// aspettano.
import { ALLINEAMENTO, DIMENSIONI, LARGHI, X, A, apri, attende } from "./comuni.mjs";

const V = `${A} .grid-surface .of-bar`;

export const PEZZI = attende("T36", [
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
  { id: "vassoio.contesto-comando", vista: "xl-tabella", prototipo: `${X} .of-sec[data-sec="table"] [data-c="t-total"]`, app: `${V} .of-sec[data-sec="table"] [data-c="t-total"]`, proprieta: ["height", "padding", "border-radius", "font", "color", "background"] },
]);

export const ANIMAZIONI = attende("T36", [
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
      },
      gesto: (page) => page.evaluate((s) => document.querySelector(s).click(), `${X} .of-tab[data-sec="insert"]`),
    },
    app: { scena: "foglio-vassoio", gesto: (page) => page.click(`${V} .of-tab[data-sec="insert"]`) },
    elementi: [
      { id: "ombra", prototipo: `${X} .of-thumb`, app: `${V} .of-thumb`, proprieta: ["geometria", "opacity"] },
      { id: "primo-comando", prototipo: `${X} .of-sec[data-sec="insert"] > :not(.gsep):not([hidden]):not([aria-disabled="true"])`, app: `${V} .of-sec[data-sec="insert"] > :not(.gsep):not([hidden]):not([aria-disabled="true"])`, proprieta: ["geometria", "opacity"] },
    ],
  },
]);
