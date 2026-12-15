// La mappa di conformità della testa del Design (T15 del piano
// `piano/cornice-disegno`): con una scelta le azioni rapide del simulatore
// (`svzQuick`, `.svz-qa` nel margine `#stack`) contro `.draw-design-testa-qa`
// dell'app, nel Design del margine; senza scelta il foglio coi colori usati
// (`svzDesignNone`, `.svz-sheet`) contro `.draw-design-testa-sheet`. Lo spazio
// è il Completo, quello che il banco apre; nel Semplice la testa è la stessa.
//
// Le scelte non sono le stesse dai due lati: nel simulatore Ctrl A sceglie
// tutto (più oggetti), nell'app la scena sceglie la prima forma. Si
// confrontano il blocco, la testata, il primo pulsante, le due pastiglie e
// «Tutto per questa scelta», che ci sono in tutti e due i casi. Si confrontano
// anche i tre fogli che la testa apre: «Tutto per questa scelta», la
// finestrella «Ruota» (solo nel Semplice, come nel simulatore) e il fumetto
// dei colori usati.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-barra   → disegno-cornice-barra.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-barra
import { apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

/// A 760 px il simulatore chiude la colonna di destra (`#right-pane`), e il
/// Design non c'è; l'app lo porta nel cassetto dell'ispettore, che le sue
/// foto a 800 px già mostrano (`disegno-fam-colore-800`).
const LARGHI = ["chiaro-1280", "scuro-1280"];

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("barra");

/// Il Design del simulatore, nel margine; dell'app, nel pannello del Design.
const PS = "#stack";
const AS = "#surface-panel-draw-design";

async function sceltaNelPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "full", modo: "modifica" });
  await page.keyboard.press("v");
  await page.keyboard.press("Control+a");
  await page.waitForSelector(`${PS} .svz-qa`, { timeout: 5000 });
}

async function foglioNelPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "full", modo: "modifica" });
  await page.waitForSelector(`${PS} .svz-sheet`, { timeout: 5000 });
}

/// Nell'app: la scena del Design con la prima forma scelta; per il foglio, Esc
/// sulla tavola toglie la scelta.
async function foglioNellApp(page) {
  await page.focus(".pane.focus .draw-surface");
  await page.keyboard.press("Escape");
  await page.waitForSelector(`${AS} .draw-design-testa-sheet`, { timeout: 5000 });
}

/// I tre fogli che la testa apre sopra la tavola: «Tutto per questa scelta»
/// (`svzAllFor`), la finestrella «Ruota» del Semplice (`svzRotateDlg`) e il
/// fumetto «Cambia … in» dei colori usati.
async function tuttoNelPrototipo(page) {
  await sceltaNelPrototipo(page);
  await page.click(`${PS} .svz-qmore`);
  await page.waitForSelector(".svz-all", { timeout: 5000 });
}

async function tuttoNellApp(page) {
  await page.waitForSelector(`${AS} .draw-design-testa-more`, { timeout: 5000 });
  await page.click(`${AS} .draw-design-testa-more`);
  await page.waitForSelector(".draw-tutto-per", { timeout: 5000 });
}

/// «Ruota…» apre la finestrella dell'angolo solo nel Semplice: nel Completo
/// l'app porta alla finestra del motore o al campo della rotazione.
async function ruotaNelPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "simple", modo: "modifica" });
  await page.keyboard.press("Control+a");
  await page.waitForSelector(`${PS} [data-svzq="object.rotate"]`, { timeout: 5000 });
  await page.click(`${PS} [data-svzq="object.rotate"]`);
  await page.waitForSelector(".svz-dlg", { timeout: 5000 });
  await page.mouse.move(0, 0);
}

async function ruotaNellApp(page) {
  await page.waitForSelector(`${AS} [data-design-testa="rotate"]`, { timeout: 5000 });
  await page.click(`${AS} [data-design-testa="rotate"]`);
  await page.waitForSelector(".draw-ruota", { timeout: 5000 });
  await page.mouse.move(0, 0);
}

async function ricoloraNelPrototipo(page) {
  await foglioNelPrototipo(page);
  await page.click(`${PS} .svz-crow`);
  await page.waitForSelector(".svz-cpop", { timeout: 5000 });
}

async function ricoloraNellApp(page) {
  await foglioNellApp(page);
  await page.click(`${AS} .draw-design-testa-crow`);
  await page.waitForSelector(".draw-design-ricolora", { timeout: 5000 });
}

export const VISTE = {
  scelta: {
    stati: LARGHI,
    prototipo: { prepara: sceltaNelPrototipo },
    app: { scena: "disegno-fam-colore", prepara: (page) => page.waitForSelector(`${AS} .draw-design-testa-qa`, { timeout: 5000 }) },
  },
  foglio: {
    stati: LARGHI,
    prototipo: { prepara: foglioNelPrototipo },
    app: { scena: "disegno-fam-colore", prepara: foglioNellApp },
  },
  tutto: {
    stati: LARGHI,
    prototipo: { prepara: tuttoNelPrototipo },
    app: { scena: "disegno-fam-colore", prepara: tuttoNellApp },
  },
  ruota: {
    stati: LARGHI,
    prototipo: { prepara: ruotaNelPrototipo },
    app: { scena: "disegno-clic-ellisse-semplice", prepara: ruotaNellApp },
  },
  ricolora: {
    stati: LARGHI,
    prototipo: { prepara: ricoloraNelPrototipo },
    app: { scena: "disegno-fam-colore", prepara: ricoloraNellApp },
  },
};

const BLOCCO = ["display", "gap", "padding"];
const TESTATA = ["display", "gap", "padding", "color", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform"];
const PULSANTE = ["display", "align-items", "gap", "height", "padding", "border-radius", "background-color", "color", "font-size", "font-weight"];
const PASTIGLIA = ["height", "padding", "border-radius", "color", "font-size", "box-shadow"];
const ALTRO = ["display", "gap", "height", "padding", "border-radius", "color", "font-size", "font-weight", "box-shadow"];
const RIGA = ["display", "align-items", "gap", "min-height", "padding", "font-size"];
const COLORE = ["display", "align-items", "gap", "height", "padding", "border-radius", "font-size"];
const FOGLIO = ["width", "padding", "border-radius", "background-color", "box-shadow", "font-size"];
const RIGA_FOGLIO = ["display", "align-items", "gap", "height", "padding", "border-radius", "color", "font-size"];
const NOTA = ["display", "gap", "margin-top", "padding", "border-top-width", "border-top-color", "color", "font-size", "line-height"];
const TITOLO = ["font-size", "font-weight", "color"];
const SPIEGA = ["color", "font-size", "line-height", "white-space"];
const PASSO = ["display", "width", "height", "border-radius", "background-color", "box-shadow"];
const COMODITA = ["display", "align-items", "gap", "height", "margin-top", "padding", "border-top-width", "border-top-color", "color", "font-size", "font-weight"];

export const PEZZI = [
  { id: "azioni.blocco", vista: "scelta", prototipo: `${PS} .svz-qa`, app: `${AS} .draw-design-testa-qa`, proprieta: BLOCCO },
  { id: "azioni.testata", vista: "scelta", prototipo: `${PS} .svz-qa .svz-qah`, app: `${AS} .draw-design-testa-qa .draw-design-testa-h`, proprieta: TESTATA },
  { id: "azioni.pulsante", vista: "scelta", prototipo: `${PS} .svz-qb`, app: `${AS} .draw-design-testa-b`, proprieta: PULSANTE },
  { id: "azioni.uguali", vista: "scelta", prototipo: `${PS} .svz-simi button`, app: `${AS} .draw-design-testa-simi button`, proprieta: PASTIGLIA },
  { id: "azioni.tutto", vista: "scelta", prototipo: `${PS} .svz-qmore`, app: `${AS} .draw-design-testa-more`, proprieta: ALTRO },
  { id: "foglio.blocco", vista: "foglio", prototipo: `${PS} .svz-sheet`, app: `${AS} .draw-design-testa-sheet`, proprieta: BLOCCO },
  { id: "foglio.misura", vista: "foglio", prototipo: `${PS} .svz-kv`, app: `${AS} .draw-design-testa-kv`, proprieta: RIGA },
  { id: "foglio.colore", vista: "foglio", prototipo: `${PS} .svz-crow`, app: `${AS} .draw-design-testa-crow`, proprieta: COLORE },
  { id: "tutto.foglio", vista: "tutto", prototipo: ".svz-all", app: ".draw-tutto-per", proprieta: FOGLIO },
  { id: "tutto.testata", vista: "tutto", prototipo: ".svz-all .svz-flyh", app: ".draw-tutto-per .draw-tutto-per-h", proprieta: TESTATA },
  { id: "tutto.sezione", vista: "tutto", prototipo: ".svz-all .svz-fam .sec", app: ".draw-tutto-per .draw-tutto-per-sec", proprieta: TESTATA },
  { id: "tutto.riga", vista: "tutto", prototipo: ".svz-all [role=menuitem]", app: ".draw-tutto-per [role=menuitem]", proprieta: RIGA_FOGLIO },
  { id: "tutto.nota", vista: "tutto", prototipo: ".svz-all .svz-allx", app: ".draw-tutto-per .draw-tutto-per-x", proprieta: NOTA },
  { id: "ruota.finestra", vista: "ruota", prototipo: ".svz-dlg", app: ".draw-ruota", proprieta: FOGLIO },
  { id: "ruota.titolo", vista: "ruota", prototipo: ".svz-dlg .svz-dt b", app: ".draw-ruota .draw-ruota-t b", proprieta: TITOLO },
  { id: "ruota.spiega", vista: "ruota", prototipo: ".svz-dlg .svz-dt span", app: ".draw-ruota .draw-ruota-t span", proprieta: SPIEGA },
  { id: "ruota.riga", vista: "ruota", prototipo: ".svz-dlg .svx-mrow", app: ".draw-ruota .draw-ruota-row", proprieta: RIGA },
  { id: "ruota.passo", vista: "ruota", prototipo: ".svz-dlg .svx-step", app: ".draw-ruota .draw-ruota-step", proprieta: PASSO },
  { id: "ruota.pulsanti", vista: "ruota", prototipo: ".svz-dlg .svz-dbtn", app: ".draw-ruota .draw-ruota-b", proprieta: BLOCCO },
  { id: "colori.fumetto", vista: "ricolora", prototipo: ".svz-cpop", app: ".draw-design-ricolora", proprieta: FOGLIO },
  { id: "foglio.comodita", vista: "foglio", prototipo: `${PS} .svz-sh`, app: `${AS} .draw-design-testa-sh`, proprieta: COMODITA },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
export const DA_COPRIRE = [];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
