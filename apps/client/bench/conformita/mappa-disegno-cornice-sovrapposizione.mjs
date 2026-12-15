// La mappa di conformità della sovrapposizione (T7 del piano
// `piano/cornice-disegno`): il puntatore della tavola (`.svv-stage` del
// simulatore contro `.draw-surface` dell'app) con la Selezione, il Rettangolo,
// il Testo e la Mano, e la griglia accesa (`.svx-grid` e `.svx-grid-big`
// contro `.draw-grid path` e `.draw-grid [data-major]`), nel Semplice, in
// modifica.
//
// Il resto della sovrapposizione (la scelta, le maniglie, la manopola, le guide
// sensibili, i punti dei tracciati e la misura) il simulatore lo disegna in SVG e
// l'app su un canvas, che non ha stili calcolati: lo coprono le prove Vitest
// (`painter/overlay.test.ts`, `motore/tracciati.test.ts`,
// `motore/punti-diretti.test.ts`), come dice il piano.
//
// Lo strumento si sceglie dal suo tasto col fuoco sulla tavola (V, R, T, H), la
// griglia con «#», in tutti e due (`svg-v27.js` 801, `svg-modi.js`).
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-sovrapposizione   → disegno-cornice-sovrapposizione.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-sovrapposizione
import { A, P, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("sovrapposizione");

const TASTO = { selezione: "v", rettangolo: "r", testo: "t", mano: "h" };

/// Il simulatore in modifica nel Semplice; `tasto` sceglie lo strumento o
/// accende la griglia.
async function nelPrototipo(page, tasto) {
  await apriNelPrototipo(page, { spazio: "simple", modo: "modifica" });
  const accesa = tasto === "#" && (await page.evaluate((p) => document.querySelector(`${p} .svx-grid`) !== null, P));
  // La griglia dal menu Viste della banda: «#» dal banco non arriva al foglio
  // come il tasto di chi scrive, e il menu fa la stessa cosa.
  if (tasto === "#" && !accesa) {
    await page.click(`${A} .draw-banda [data-banda="views"]`);
    await page.locator("#context-menu [role='menuitemcheckbox']").first().click();
    await page.keyboard.press("Escape");
    await page.locator(`${A} .draw-surface`).first().focus();
  } else if (!accesa) await page.keyboard.press(tasto);
  await page.waitForTimeout(300);
}

/// L'app nel Semplice (dalla banda, come la mappa delle opzioni), col fuoco
/// sul foglio.
async function nellApp(page, tasto) {
  await page.waitForSelector('.draw-banda:not([hidden]) [data-banda="space"]');
  // La griglia si legge nel Completo, dove il banco parte: nel Semplice si
  // accende solo con la parte `grid` del Semplice, che porta il ramo della banda; i suoi
  // colori sono gli stessi nei due spazi.
  if (tasto !== "#") {
    await page.click('.draw-banda [data-banda="space"]');
    await page.locator("#context-menu [role='menuitemradio']").filter({ hasText: /Semplice|Simple/ }).first().click();
    await page.waitForSelector("#context-menu", { state: "hidden" });
  }
  await page.locator(`${A} .draw-surface`).first().focus();
  await page.keyboard.press("Escape");
  // La griglia è un interruttore che si ricorda fra uno stato e l'altro: «#»
  // solo se è spenta.
  const accesa = tasto === "#" && (await page.evaluate((a) => {
    const g = document.querySelector(`${a} .draw-grid`);
    return g !== null && getComputedStyle(g).display !== "none";
  }, A));
  if (!accesa) await page.keyboard.press(tasto);
  await page.waitForTimeout(300);
}

const vista = (tasto, attesa) => ({
  stati: TUTTI,
  prototipo: {
    prepara: async (page) => {
      await nelPrototipo(page, tasto);
      if (attesa) await page.waitForSelector(`${P} ${attesa.prototipo}`, { state: "attached", timeout: 10000 });
    },
  },
  app: {
    scena: "draw-open",
    prepara: async (page) => {
      await nellApp(page, tasto);
      if (attesa) await page.waitForSelector(`${A} ${attesa.app}`, { state: "attached", timeout: 10000 });
    },
  },
});

export const VISTE = {
  selezione: vista(TASTO.selezione),
  rettangolo: vista(TASTO.rettangolo),
  testo: vista(TASTO.testo),
  mano: vista(TASTO.mano),
  griglia: vista("#", { prototipo: ".svx-grid", app: ".draw-grid path" }),
};

const tavola = (v) => ({ id: `${v}.tavola`, vista: v, prototipo: `${P} .svv-stage`, app: `${A} .draw-surface`, proprieta: ["cursor"] });
const RIGA = ["stroke", "stroke-width", "shape-rendering", "fill"];

export const PEZZI = [
  tavola("selezione"),
  tavola("rettangolo"),
  tavola("testo"),
  tavola("mano"),
  { id: "griglia.riga", vista: "griglia", prototipo: `${P} .svx-grid:not(.svx-grid-big)`, app: `${A} .draw-grid path:not([data-major])`, proprieta: RIGA },
  { id: "griglia.grossa", vista: "griglia", prototipo: `${P} .svx-grid-big`, app: `${A} .draw-grid [data-major]`, proprieta: RIGA },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
export const DA_COPRIRE = [];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
