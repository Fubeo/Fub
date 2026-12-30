// La mappa di conformità del menu ≡ del disegno a due piani (T12 del piano
// `piano/cornice-disegno`): il primo piano del simulatore (`svzMenu` senza
// gruppo, `.svz-menu`) contro `.draw-menu-foglio` dell'app, e il secondo piano
// di «Oggetto» (`.svz-subm`) contro `.draw-menu-gruppo`. Lo spazio è il
// Completo, l'unico dove il simulatore ha il ≡; l'app ha l'indice di prova del
// banco (`?indice=prova`), che ha le stesse voci del simulatore.
//
// Il ≡ del simulatore sta nell'astuccio (`[data-svz="menu"]`); quello dell'app
// nella testata del disegno (la scena del banco ha la colonna), che apre lo
// stesso menu della barra fluttuante (`apriMenuDisegno`).
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-menu   → disegno-cornice-menu.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-menu
import { P, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("menu");

const SCENA = "disegno-tavolozza";
const ANCORA = '.draw-header button[aria-label="Disegno"]';

/// Il simulatore: il Completo in modifica con tutto scelto, come la scena
/// dell'app che ha un oggetto scelto (le voci che chiedono una scelta sono
/// accese dai due lati), poi il ≡.
async function primoNelPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "full", modo: "modifica" });
  await page.keyboard.press("v");
  await page.keyboard.press("Control+a");
  await page.click(`${P} [data-svz="menu"]`);
  await page.waitForSelector(".svz-menu [data-svzg]", { timeout: 5000 });
}

async function gruppoNelPrototipo(page) {
  await primoNelPrototipo(page);
  await page.click('.svz-menu [data-svzg="oggetto"]');
  await page.waitForSelector(".svz-subm [data-svzr]", { timeout: 5000 });
}

/// L'app: la scena ha il Completo con l'indice di prova e il primo oggetto
/// scelto. Il menu aperto prima che il motore sia pronto ha la nota col tasto
/// della ricerca di Fub, Ctrl+/ (col motore è Ctrl+Maiusc+/): si chiude e si riapre.
async function primoNellApp(page) {
  // La scena lascia aperta la ricerca con «sposta»: il primo Esc svuota il campo,
  // il secondo la chiude.
  for (let prova = 0; prova < 3 && (await page.locator(".draw-commands-dialog:visible").count()) > 0; prova += 1) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  }
  await page.waitForSelector(".draw-commands-dialog", { state: "hidden", timeout: 5000 });
  for (let prova = 0; ; prova += 1) {
    await page.click(ANCORA);
    await page.waitForSelector(".draw-menu-foglio [data-gruppo]", { timeout: 5000 });
    if ((await page.locator(".draw-menu-foglio .menu-note kbd").filter({ hasNotText: /^Ctrl[ +]\/$/ }).count()) > 0) break;
    if (prova === 10) throw new Error("il motore del Completo non è pronto: la nota del menu porta ancora il tasto della ricerca di Fub");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  }
}

async function gruppoNellApp(page) {
  await primoNellApp(page);
  await page.click('.draw-menu-foglio [data-gruppo]:has-text("Oggetto")');
  await page.waitForSelector(".draw-menu-gruppo .sec", { timeout: 5000 });
}

export const VISTE = {
  primo: { stati: TUTTI, prototipo: { prepara: primoNelPrototipo }, app: { scena: SCENA, prepara: primoNellApp } },
  gruppo: { stati: TUTTI, prototipo: { prepara: gruppoNelPrototipo }, app: { scena: SCENA, prepara: gruppoNellApp } },
};

const FOGLIO = ["width", "border-radius", "background-color", "box-shadow", "font-size"];
const RIGA = ["display", "align-items", "gap", "height", "padding", "border-radius", "color", "font-size", "font-weight"];
const CONTO = ["color", "font-size", "font-style", "margin-left"];
const NOTA = ["padding", "color", "font-size", "line-height", "white-space"];
const TASTO = ["padding-left", "color", "font-size", "font-family"];
const SEZIONE = ["display", "align-items", "gap", "height", "padding", "color", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform"];
const NUMERO = ["margin-left", "font-weight", "letter-spacing", "text-transform", "opacity"];

export const PEZZI = [
  { id: "primo.foglio", vista: "primo", prototipo: ".svz-menu", app: ".draw-menu-foglio", proprieta: FOGLIO },
  { id: "primo.gruppo", vista: "primo", prototipo: ".svz-menu [data-svzg]", app: ".draw-menu-foglio [data-gruppo]", proprieta: RIGA },
  { id: "primo.conto", vista: "primo", prototipo: ".svz-menu .svz-sub", app: ".draw-menu-foglio .svz-sub", proprieta: CONTO },
  { id: "primo.nota", vista: "primo", prototipo: ".svz-menu .menu-note", app: ".draw-menu-foglio .menu-note", proprieta: NOTA },
  { id: "gruppo.foglio", vista: "gruppo", prototipo: ".svz-subm", app: ".draw-menu-gruppo", proprieta: FOGLIO },
  { id: "gruppo.indietro", vista: "gruppo", prototipo: '.svz-subm [data-svzg=""]', app: ".draw-menu-gruppo [data-indietro]", proprieta: RIGA },
  { id: "gruppo.testa", vista: "gruppo", prototipo: ".svz-subm .sec", app: ".draw-menu-gruppo .sec", proprieta: SEZIONE },
  { id: "gruppo.numero", vista: "gruppo", prototipo: ".svz-subm .sec > span", app: ".draw-menu-gruppo .sec > span", proprieta: NUMERO },
  { id: "gruppo.voce", vista: "gruppo", prototipo: ".svz-subm [data-svzr]", app: ".draw-menu-gruppo button[role^=menuitem]:not([data-indietro])", proprieta: RIGA },
  { id: "gruppo.tasto", vista: "gruppo", prototipo: ".svz-subm [data-svzr] kbd", app: ".draw-menu-gruppo button kbd", proprieta: TASTO },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
// Il Semplice non ha il ≡ nel simulatore (l'astuccio lo mostra solo nel Completo):
// il suo menu è lo stesso foglio con le voci di Fub, provato in `menu-disegno.test.ts`.
export const DA_COPRIRE = [
  { id: "semplice.menu", prototipo: ".svz-menu", app: ".draw-menu-foglio", perche: "nel simulatore il ≡ è solo del Completo; il foglio del Semplice è lo stesso, con le voci di Fub (menu-disegno.test.ts)" },
];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
