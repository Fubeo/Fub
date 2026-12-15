// La mappa di conformità della fila delle opzioni e della scheda dello spessore
// (T11 del piano `piano/cornice-disegno`): `.pdk.svz-opts` e `.pdk-pop.svz-wpop`
// del simulatore contro `.draw-opzioni` e `.draw-spessore-foglio` dell'app, nel
// Semplice, con la Penna, il Rettangolo e il Contagocce; la scheda aperta dal
// pulsante dello spessore; l'entrata della scheda.
//
// Lo strumento si sceglie dalla tastiera (P, R, I col fuoco sul foglio), come chi
// la usa, nell'app e nel simulatore (`svg-tools.js` 812, `svg-v27.js` 801).
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-opzioni   → disegno-cornice-opzioni.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-opzioni
import { A, P, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("opzioni");

const TASTO_APP = { penna: "p", rettangolo: "r", contagocce: "i" };

/// Il simulatore in modifica nel Semplice, con lo strumento `quale` in mano.
async function filaNelPrototipo(page, quale) {
  await apriNelPrototipo(page, { spazio: "simple", modo: "modifica" });
  // I globali degli script del simulatore non si vedono da `page.evaluate`: lo
  // strumento si prende col suo tasto, come nell'app (`svg-tools.js` 812,
  // `svg-v27.js` 801), col fuoco sulla tavola dal clic di `apriNelPrototipo`.
  await page.keyboard.press(TASTO_APP[quale]);
  await page.waitForSelector(`${P} .svz-opts:not([hidden])`, { timeout: 10000 });
  await page.waitForTimeout(300);
}

/// L'app nel Semplice (dalla banda, come la mappa del radiale), lo strumento
/// dal suo tasto col fuoco sul foglio. Con la barra fluttuante (`draw-barra`), che
/// l'app dà di serie e il simulatore mostra: con la colonna la fila sta in alto.
async function filaNellApp(page, quale) {
  await page.waitForSelector('.draw-banda:not([hidden]) [data-banda="space"]');
  await page.click('.draw-banda [data-banda="space"]');
  // Il banco del confronto parla italiano, quello delle animazioni a volte inglese.
  await page.locator("#context-menu [role='menuitemradio']").filter({ hasText: /Semplice|Simple/ }).first().click();
  await page.waitForSelector("#context-menu", { state: "hidden" });
  await page.locator(`${A} .draw-surface`).first().focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press(TASTO_APP[quale]);
  await page.waitForSelector(`${A} .draw-opzioni:not([hidden])`, { timeout: 10000 });
  await page.waitForTimeout(300);
}

/// La scheda dello spessore, dal suo pulsante nella fila.
async function schedaNelPrototipo(page) {
  await filaNelPrototipo(page, "penna");
  await page.click(`${P} .svz-opts .svz-wb`);
  await page.waitForSelector(".svz-wpop", { timeout: 10000 });
  await page.waitForTimeout(400);
}
async function schedaNellApp(page) {
  await filaNellApp(page, "penna");
  await page.click(`${A} .draw-opzioni .draw-opzioni-wbtn`);
  await page.waitForSelector(".draw-spessore-foglio", { timeout: 10000 });
  await page.waitForTimeout(400);
}

const vista = (quale) => ({
  stati: TUTTI,
  prototipo: { prepara: (page) => filaNelPrototipo(page, quale) },
  app: { scena: "draw-barra", prepara: (page) => filaNellApp(page, quale) },
});

export const VISTE = {
  "fila-penna": vista("penna"),
  "fila-rettangolo": vista("rettangolo"),
  "fila-contagocce": vista("contagocce"),
  scheda: {
    stati: TUTTI,
    prototipo: { prepara: schedaNelPrototipo },
    app: { scena: "draw-barra", prepara: schedaNellApp },
  },
};

const S = `${P} .svz-opts`;
const F = `${A} .draw-opzioni`;
const FILA = ["display", "align-items", "gap", "padding", "border-radius", "background-color", "box-shadow", "z-index", "bottom"];
/// A 700 px la fila non ci sta e si piega (`data-fold`, svg-v27.css 222): nomi e frasi
/// spariscono nel prototipo come nell'app, quindi si confrontano solo a 1280.
const LARGHI = ["chiaro-1280", "scuro-1280"];
const NOME = ["color", "font-size", "font-weight", "line-height", "white-space"];
const SEP = ["width", "height", "margin", "background-color"];

/// I pezzi che ogni fila ha: la fila, il nome dello strumento, il separatore.
const comuni = (v) => [
  { id: `${v}.fila`, vista: v, prototipo: S, app: F, proprieta: FILA },
  { id: `${v}.nome`, vista: v, prototipo: `${S} .svz-ot:not(.svz-ots)`, app: `${F} .draw-opzioni-nome`, proprieta: NOME, stati: LARGHI },
  // Il contagocce ha un solo separatore, quello dopo il nome, che piegando sparisce.
  { id: `${v}.separatore`, vista: v, prototipo: `${S} .pdk-sep`, app: `${F} .draw-opzioni-sep`, proprieta: SEP, ...(v === "fila-contagocce" ? { stati: LARGHI } : {}) },
];

/// I colori, «Altri colori» e lo spessore, che hanno la penna e le forme.
const disegna = (v) => [
  { id: `${v}.colore`, vista: v, prototipo: `${S} .pdk-c`, app: `${F} .draw-opzioni-col`, proprieta: ["width", "height", "border-radius"] },
  { id: `${v}.altri-colori`, vista: v, prototipo: `${S} [data-svzo="pal"]`, app: `${F} .draw-opzioni-more`, proprieta: ["width", "height", "border-radius", "color"] },
  { id: `${v}.spessore`, vista: v, prototipo: `${S} .svz-wb`, app: `${F} .draw-opzioni-wbtn`, proprieta: ["display", "height", "gap", "padding", "border-radius", "color"] },
  { id: `${v}.spessore-punto`, vista: v, prototipo: `${S} .svz-wbd`, app: `${F} .draw-opzioni-wdot`, proprieta: ["width", "height"] },
  { id: `${v}.spessore-valore`, vista: v, prototipo: `${S} .svz-wbv`, app: `${F} .draw-opzioni-wval`, proprieta: ["font-size", "font-weight", "line-height", "font-variant-numeric"] },
  { id: `${v}.segm`, vista: v, prototipo: `${S} .segm`, app: `${F} .segm`, proprieta: ["height", "font-size"] },
];

const W = ".svz-wpop";
const WA = ".draw-spessore-foglio";

export const PEZZI = [
  ...comuni("fila-penna"),
  ...disegna("fila-penna"),
  { id: "fila-penna.etichetta", vista: "fila-penna", prototipo: `${S} .svz-ots`, app: `${F} .draw-opzioni-lbl`, proprieta: ["color", "font-size", "font-weight"], stati: LARGHI },
  ...comuni("fila-rettangolo"),
  ...disegna("fila-rettangolo"),
  ...comuni("fila-contagocce"),
  { id: "fila-contagocce.frase", vista: "fila-contagocce", prototipo: `${S} .svz-on`, app: `${F} .draw-opzioni-lbl`, proprieta: ["color", "font-size", "white-space"], stati: LARGHI },
  { id: "scheda.foglio", vista: "scheda", prototipo: W, app: WA, proprieta: ["width", "border-radius", "background-color", "box-shadow"] },
  { id: "scheda.carta", vista: "scheda", prototipo: `${W} .svz-wpaper`, app: `${WA} .draw-spessore-carta`, proprieta: ["height", "border-radius", "overflow"] },
  { id: "scheda.numero", vista: "scheda", prototipo: `${W} .svz-van input`, app: `${WA} .draw-spessore-num input`, proprieta: ["font-size", "font-weight", "line-height"] },
  { id: "scheda.suggerimento", vista: "scheda", prototipo: `${W} .svz-vah`, app: `${WA} .draw-spessore-hint`, proprieta: ["font-size", "font-weight", "white-space"] },
  { id: "scheda.titolo", vista: "scheda", prototipo: `${W} .svz-wh`, app: `${WA} .draw-spessore-h`, proprieta: ["color", "font-size", "font-weight", "letter-spacing", "text-transform"] },
  { id: "scheda.voce", vista: "scheda", prototipo: `${W} .svz-wm`, app: `${WA} .draw-spessore-voce`, proprieta: ["width", "height", "border-radius"] },
];

export const DA_COPRIRE = [
  {
    id: "fila-stella.passi",
    prototipo: `${S} .set-step`,
    app: `${F} .draw-opzioni-step`,
    perche: "Raggio, Lati e Punte compaiono col rettangolo arrotondato, il poligono e la stella, che nell'app non hanno un tasto e si scelgono dal cassetto (T10): la vista arriva con lui. I passi li provano i test della fila",
  },
  {
    id: "fila-motore",
    prototipo: `${S} .svz-on`,
    app: `${F} .fila-motore`,
    perche: "nel Completo lo strumento del motore si sceglie dalla barra con la sua famiglia pronta, che la scena del banco non carica; il simulatore al suo posto ha solo una frase («qui si vede soltanto»). Il montaggio lo provano i test della fila",
  },
  {
    id: "fila-gomma",
    prototipo: null,
    app: `${F} .draw-group`,
    perche: "la Gomma nel simulatore non ha la fila (non è in SVK_DRAW): come cancella è una funzione dell'app, scritta nelle eccezioni del piano",
  },
];

export const ANIMAZIONI = [
  /// L'entrata della scheda dello spessore: da 6 px più in basso e trasparente,
  /// in 150 ms (`svzWPop`, svg-v27.js 645).
  {
    id: "scheda.entrata",
    stati: ["chiaro-1280", "scuro-1280"],
    prototipo: {
      prepara: (page) => filaNelPrototipo(page, "penna"),
      gesto: (page) => page.click(`${P} .svz-opts .svz-wb`),
      attende: ".svz-wpop",
    },
    app: {
      scena: "draw-barra",
      prepara: (page) => filaNellApp(page, "penna"),
      gesto: (page) => page.click(`${A} .draw-opzioni .draw-opzioni-wbtn`),
      attende: ".draw-spessore-foglio",
    },
    elementi: [{ id: "scheda", prototipo: ".svz-wpop", app: ".draw-spessore-foglio", proprieta: ["geometria", "opacity"] }],
  },
];

export const DA_COPRIRE_ANIMAZIONI = [];
