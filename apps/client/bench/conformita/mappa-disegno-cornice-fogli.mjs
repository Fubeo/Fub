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
import { apriRicercaComandi, openDrawing, scegliPrimo } from "../scene/gesti-disegno.mjs";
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
/// A ricerca vuota l'app mostra i comandi dell'indice vero («Per questa scelta»), che
/// l'indice di prova della scena `disegno-tavolozza` non ha: la vista riapre la stessa
/// pagina senza `indice=prova`, sceglie un oggetto e apre la ricerca dal menu ≡.
async function vuotaNellApp(page) {
  const url = new URL(page.url());
  url.searchParams.delete("indice");
  await page.goto(url.href, { waitUntil: "load" });
  await openDrawing(page);
  await scegliPrimo(page);
  await apriRicercaComandi(page);
  await page.waitForSelector(`${AF} .svz-res button[role=option]`, { timeout: 15000 });
}

/// Il «+» (`svxMorePop`): in tutti e due dalla banda, Viste › «Passo della griglia e altro…».
async function piuNelPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "full", modo: "modifica" });
  await page.click(`${P} [data-svzb="views"]`);
  await page.locator(".context-menu button[role=menuitem]").last().click();
  await page.waitForSelector(".svx-more", { timeout: 5000 });
  // Il puntatore resta dove ha cliccato: lontano, perché il campo a passi non sia in hover.
  await page.mouse.move(0, 0);
}

async function piuNellApp(page) {
  await page.keyboard.press("Escape");
  await page.waitForSelector(AF, { state: "detached", timeout: 5000 });
  await page.click('.draw-banda [data-banda="views"]');
  await page.waitForSelector(".context-menu [role^=menuitem]", { timeout: 5000 });
  await page.locator(".context-menu [role^=menuitem]").last().click();
  await page.waitForSelector(".draw-piu-foglio", { timeout: 5000 });
  await page.mouse.move(0, 0);
}

/// Il cassetto «Tutti gli strumenti» (`svzDrawer`): nel simulatore dal «+»
/// dell'astuccio, nell'app dalla casella in fondo alla colonna (la scena
/// `disegno-cassetto`): l'astuccio è sostituito dalla barra fluttuante.
async function cassettoNelPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "full", modo: "modifica" });
  await page.click(`${P} [data-svz="all"]`);
  await page.waitForSelector(`${PC} .svz-cols [role=menuitem]`, { timeout: 5000 });
}

export const VISTE = {
  vuota: { stati: TUTTI, prototipo: { prepara: vuotaNelPrototipo }, app: { scena: SCENA, prepara: vuotaNellApp } },
  cerca: { stati: TUTTI, prototipo: { prepara: cercaNelPrototipo }, app: { scena: SCENA } },
  piu: { stati: TUTTI, prototipo: { prepara: piuNelPrototipo }, app: { scena: SCENA, prepara: piuNellApp } },
  cassetto: { stati: TUTTI, prototipo: { prepara: cassettoNelPrototipo }, app: { scena: "disegno-cassetto" } },
};

const PC = ".svz-drawer";
const AC = ".draw-cassetto";
const CASSETTO = ["padding", "border-radius", "background-color", "box-shadow", "font-size"];
const CASSETTO_TITOLO = ["color", "font-size", "font-weight", "white-space"];
const CASSETTO_CONTO = ["color", "font-variant-numeric"];
const CASSETTO_TESTA = ["display", "align-items", "gap", "padding"];
const CASSETTO_FAMIGLIA = ["display", "height", "padding", "border-radius", "background-color", "color", "font-size", "white-space"];
const CASSETTO_RIGA = ["display", "align-items", "gap", "height", "padding", "border-radius", "color", "font-size", "text-align"];
const CASSETTO_TASTO = ["padding-left", "color", "font-size", "font-family"];

const PIU = ".svx-more";
const APIU = ".draw-piu-foglio";
const PIU_FOGLIO = ["width", "padding", "border-radius", "background-color", "box-shadow"];
const PIU_TITOLETTO = ["margin", "color", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform"];
const PIU_NOTA = ["margin", "color", "font-size", "line-height"];
const PIU_RIGA = ["display", "align-items", "justify-content", "min-height", "padding", "color", "font-size"];
const PIU_PASSO = ["display", "width", "height", "border-radius", "background-color", "box-shadow"];
const PIU_VALORE = ["color", "font-size", "font-weight", "text-align"];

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
  { id: "piu.foglio", vista: "piu", prototipo: PIU, app: APIU, proprieta: PIU_FOGLIO },
  { id: "piu.titoletto", vista: "piu", prototipo: `${PIU} .svx-mh`, app: `${APIU} .draw-piu-h`, proprieta: PIU_TITOLETTO },
  { id: "piu.nota", vista: "piu", prototipo: `${PIU} .svx-mnote`, app: `${APIU} .draw-piu-note`, proprieta: PIU_NOTA },
  { id: "piu.riga.passo", vista: "piu", prototipo: `${PIU} .svx-mrow`, app: `${APIU} .draw-piu-row:has(.draw-piu-step)`, proprieta: PIU_RIGA },
  { id: "piu.passo", vista: "piu", prototipo: `${PIU} .svx-step`, app: `${APIU} .draw-piu-step`, proprieta: PIU_PASSO },
  { id: "cassetto.foglio", vista: "cassetto", prototipo: PC, app: AC, proprieta: CASSETTO },
  { id: "cassetto.testa", vista: "cassetto", prototipo: `${PC} .svz-dh`, app: `${AC} .svz-dh`, proprieta: CASSETTO_TESTA },
  { id: "cassetto.titolo", vista: "cassetto", prototipo: `${PC} .svz-dh b`, app: `${AC} .svz-dh b`, proprieta: CASSETTO_TITOLO },
  { id: "cassetto.conto", vista: "cassetto", prototipo: `${PC} .svz-dh > span`, app: `${AC} .svz-dh > span`, proprieta: CASSETTO_CONTO },
  { id: "cassetto.campo", vista: "cassetto", prototipo: `${PC} .svz-sr`, app: `${AC} .svz-sr`, proprieta: CAMPO },
  { id: "cassetto.famiglia", vista: "cassetto", prototipo: `${PC} .svz-famnav button[aria-current="false"]`, app: `${AC} .svz-famnav button[aria-current="false"]`, proprieta: CASSETTO_FAMIGLIA },
  { id: "cassetto.famiglia.scelta", vista: "cassetto", prototipo: `${PC} .svz-famnav button[aria-current="true"]`, app: `${AC} .svz-famnav button[aria-current="true"]`, proprieta: CASSETTO_FAMIGLIA },
  { id: "cassetto.sezione", vista: "cassetto", prototipo: `${PC} .svz-fam .sec`, app: `${AC} .svz-fam .sec`, proprieta: SEZIONE },
  { id: "cassetto.riga", vista: "cassetto", prototipo: `${PC} .svz-cols button[role=menuitem]:not(.svz-cur)`, app: `${AC} .svz-cols button[role=menuitem]:not(.svz-cur)`, proprieta: CASSETTO_RIGA },
  { id: "cassetto.tasto", vista: "cassetto", prototipo: `${PC} .svz-cols button kbd`, app: `${AC} .svz-cols button kbd`, proprieta: CASSETTO_TASTO },
  { id: "piu.passo.valore", vista: "piu", prototipo: `${PIU} .svx-step .st-v`, app: `${APIU} .draw-piu-step output`, proprieta: PIU_VALORE },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
// Il cassetto si apre accanto alla colonna e non al centro della tavola: la sua
// larghezza segue la finestra, non la tavola, e non si confronta. Il «+» si apre
// dalla banda.
export const DA_COPRIRE = [
  { id: "semplice.ricerca", prototipo: PF, app: AF, perche: "il banco apre il Completo; la ricerca del Semplice è lo stesso foglio col segnaposto corto e senza «Design», provata in command-search.test.ts" },
];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
