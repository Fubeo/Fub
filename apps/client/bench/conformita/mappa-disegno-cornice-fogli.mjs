// La mappa di conformità dei fogli del disegno (T10 del piano
// `piano/cornice-disegno`): il foglio `svzSearch` del simulatore (`.svz-search`)
// contro `.draw-ricerca` dell'app, a ricerca vuota e con «sposta». Lo spazio è
// il Completo con tutto scelto nel simulatore e un oggetto scelto nell'app (la
// scena `disegno-tavolozza`, con l'indice di prova del banco).
//
// Nel simulatore la ricerca si apre da «Cerca» dell'astuccio; nell'app dal menu ≡
// («Cerca un comando…»), perché nel Completo col motore Ctrl / è un altro comando.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-fogli   → disegno-cornice-fogli.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-fogli
import { P, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("fogli");

const SCENA = "disegno-tavolozza";
const PF = ".svz-search";
const AF = ".draw-ricerca";

async function vuotaNelPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "full", modo: "modifica" });
  await page.keyboard.press("v");
  await page.keyboard.press("Control+a");
  await page.click(`${P} [data-svz="search"]`);
  await page.waitForSelector(`${PF} .svz-res [data-svzr]`, { timeout: 5000 });
}

async function cercaNelPrototipo(page) {
  await vuotaNelPrototipo(page);
  await page.fill(`${PF} .svz-sr input`, "sposta");
  await page.waitForSelector(`${PF} .svz-chips button`, { timeout: 5000 });
}

/// L'app: la scena apre la ricerca con «sposta»; a ricerca vuota si svuota il campo.
async function vuotaNellApp(page) {
  await page.fill(`${AF} .svz-sr input`, "");
  await page.waitForFunction((af) => document.querySelector(`${af} .svz-chips`)?.childElementCount === 0, AF);
}

export const VISTE = {
  vuota: { stati: TUTTI, prototipo: { prepara: vuotaNelPrototipo }, app: { scena: SCENA, prepara: vuotaNellApp } },
  cerca: { stati: TUTTI, prototipo: { prepara: cercaNelPrototipo }, app: { scena: SCENA } },
};

const FOGLIO = ["width", "padding", "border-radius", "background-color", "box-shadow", "font-size"];
const CAMPO = ["display", "align-items", "gap", "height", "margin-bottom", "padding", "border-radius", "background-color", "color", "font-size"];
const TASTO_ESC = ["color", "font-size", "font-family"];
const PASTIGLIA = ["display", "align-items", "height", "padding", "border-radius", "box-shadow", "color", "font-size"];
const CONTO = ["margin-left", "color", "font-weight"];
const SEZIONE = ["display", "align-items", "gap", "padding", "color", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform"];
const RIGA = ["display", "align-items", "gap", "height", "padding", "border-radius", "color", "font-size"];
const DOVE = ["max-width", "color", "font-size"];
const NOTA = ["display", "gap", "margin-top", "padding", "border-top-width", "border-top-color", "color", "font-size", "line-height"];

export const PEZZI = [
  { id: "vuota.foglio", vista: "vuota", prototipo: PF, app: AF, proprieta: FOGLIO },
  { id: "vuota.campo", vista: "vuota", prototipo: `${PF} .svz-sr`, app: `${AF} .svz-sr`, proprieta: CAMPO },
  { id: "vuota.esc", vista: "vuota", prototipo: `${PF} .svz-sr kbd`, app: `${AF} .svz-sr kbd`, proprieta: TASTO_ESC },
  { id: "vuota.sezione", vista: "vuota", prototipo: `${PF} .svz-res .sec`, app: `${AF} .svz-res .sec`, proprieta: SEZIONE },
  { id: "vuota.riga", vista: "vuota", prototipo: `${PF} .svz-res [data-svzr]`, app: `${AF} .svz-res button[role=option]`, proprieta: RIGA },
  { id: "vuota.nota", vista: "vuota", prototipo: `${PF} .svz-allx`, app: `${AF} .svz-allx`, proprieta: NOTA },
  { id: "cerca.pastiglia", vista: "cerca", prototipo: `${PF} .svz-chips button:not(.svz-go)`, app: `${AF} .svz-chips button:not(.svz-go)`, proprieta: PASTIGLIA },
  { id: "cerca.pastiglia.accesa", vista: "cerca", prototipo: `${PF} .svz-chips button.svz-go`, app: `${AF} .svz-chips button.svz-go`, proprieta: PASTIGLIA },
  { id: "cerca.conto", vista: "cerca", prototipo: `${PF} .svz-chips button b`, app: `${AF} .svz-chips button b`, proprieta: CONTO },
  { id: "cerca.riga", vista: "cerca", prototipo: `${PF} .svz-res [data-svzr]`, app: `${AF} .svz-res button[role=option]`, proprieta: RIGA },
  { id: "cerca.dove", vista: "cerca", prototipo: `${PF} .svz-res .svz-where`, app: `${AF} .svz-res .svz-where`, proprieta: DOVE },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
// Il cassetto «Tutti gli strumenti» e il «+» dell'astuccio non ci sono: l'astuccio
// (T9) è sostituito dalla barra fluttuante, che ha la sua Libreria (registro del piano).
export const DA_COPRIRE = [
  { id: "semplice.ricerca", prototipo: PF, app: AF, perche: "il banco apre il Completo; la ricerca del Semplice è lo stesso foglio col segnaposto corto e senza «Design», provata in command-search.test.ts" },
];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
