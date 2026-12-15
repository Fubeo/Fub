// La mappa di conformità del menu radiale (T17 del piano `piano/cornice-disegno`):
// `.svr` del simulatore contro `.draw-radial` dell'app, aperto dalla tastiera
// (Maiusc F10 col fuoco sul foglio e niente di scelto) nei due spazi. Gli
// spicchi del simulatore sono `<g>` dell'SVG, quelli dell'app pulsanti sopra
// l'SVG: si confrontano la forma (anello, pozzo, ombra, tacca), il centro e la
// pillola, non i pulsanti.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-radiale   → disegno-cornice-radiale.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-radiale
import { A, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("radiale");

/// Il radiale del simulatore: il fuoco nella vista in modifica, Maiusc F10.
async function apriRadialeNelPrototipo(page, spazio) {
  // Dopo il clic sulla tavola e Ctrl E il fuoco è nella vista (`svv`), dove
  // Maiusc F10 apre il radiale (`svg-v28.js` 791–798).
  await apriNelPrototipo(page, { spazio, modo: "modifica" });
  await page.keyboard.press("Shift+F10");
  // Il posto (`.svr-at`) è largo zero: si aspetta il disegno, che ha una misura.
  await page.waitForSelector(".svr .svr-svg", { timeout: 10000 });
  // L'entrata ha finito: le molle a riposo.
  await page.waitForTimeout(600);
}

/// Il radiale dell'app: lo stesso gesto, dopo aver scelto lo spazio dalla banda.
async function apriRadialeNellApp(page, spazio) {
  if (spazio === "simple") {
    await page.waitForSelector('.draw-banda:not([hidden]) [data-banda="space"]');
    await page.click('.draw-banda [data-banda="space"]');
    await page.click("#context-menu [role='menuitemradio']:has-text('Semplice')");
    await page.waitForSelector("#context-menu", { state: "hidden" });
  }
  await page.locator(`${A} .draw-surface`).first().focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+F10");
  // Col menu della selezione (di serie) il radiale è la sua ultima voce
  // (`keys.ts`); senza, Maiusc F10 lo apre da sé. Il banco è in inglese.
  const primo = await Promise.race([
    page.waitForSelector(".draw-radial .draw-radial-svg", { timeout: 10000 }).then(() => "radiale"),
    page.waitForSelector("#context-menu [role='menuitem']", { timeout: 10000 }).then(() => "menu"),
  ]);
  if (primo === "menu") {
    // Per tastiera, come chi lo usa: il radiale è l'ultima voce del menu,
    // qualunque sia la sua etichetta.
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".draw-radial .draw-radial-svg", { timeout: 10000 });
  }
  await page.waitForTimeout(600);
}

export const VISTE = {
  "radiale-semplice": {
    stati: TUTTI,
    prototipo: { prepara: (page) => apriRadialeNelPrototipo(page, "simple") },
    app: { scena: "draw-open", prepara: (page) => apriRadialeNellApp(page, "simple") },
  },
  "radiale-completo": {
    stati: TUTTI,
    prototipo: { prepara: (page) => apriRadialeNelPrototipo(page, "full") },
    app: { scena: "draw-open", prepara: (page) => apriRadialeNellApp(page, "full") },
  },
};

const pezzi = (vista) => [
  { id: `${vista}.strato`, vista, prototipo: ".svr", app: ".draw-radial", proprieta: ["z-index", "touch-action", "outline-style"] },
  { id: `${vista}.posto`, vista, prototipo: ".svr .svr-at", app: ".draw-radial .draw-radial-at", proprieta: ["position", "width", "height", "pointer-events"] },
  { id: `${vista}.svg`, vista, prototipo: ".svr .svr-svg", app: ".draw-radial .draw-radial-svg", proprieta: ["left", "top", "width", "height", "overflow", "pointer-events"] },
  { id: `${vista}.ombra`, vista, prototipo: ".svr .svr-rs", app: ".draw-radial .draw-radial-rs", proprieta: ["filter"] },
  { id: `${vista}.anello`, vista, prototipo: ".svr .svr-donut", app: ".draw-radial .draw-radial-donut", proprieta: ["fill"] },
  { id: `${vista}.pozzo`, vista, prototipo: ".svr .svr-well", app: ".draw-radial .draw-radial-well", proprieta: ["fill"] },
  { id: `${vista}.tacca`, vista, prototipo: ".svr .svr-notch", app: ".draw-radial .draw-radial-notch", proprieta: ["fill", "stroke", "stroke-width", "stroke-linejoin"] },
  {
    id: `${vista}.pillola`,
    vista,
    prototipo: ".svr .svr-read",
    app: ".draw-radial .draw-radial-caption",
    proprieta: ["top", "gap", "padding", "border-radius", "background-color", "box-shadow", "color", "font-size", "font-weight", "line-height", "translate"],
  },
];

export const PEZZI = [...pezzi("radiale-semplice"), ...pezzi("radiale-completo")];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
export const DA_COPRIRE = [];
/// La scelta di una voce dell'anello di dentro (T21): la bolla che corre e scoppia,
/// l'immagine ferma che esce e la pillola col nome (`svrPicked`, `svrClose` con
/// scelta, `svrFlash`; svg-v28.js 626–705). La voce è la casella a destra (`e`), uno
/// strumento: Annulla in alto è spento finché non c'è niente da annullare.
export const ANIMAZIONI = [
  {
    id: "scelta.dentro",
    stati: ["chiaro-1280", "scuro-1280"],
    prototipo: {
      prepara: (page) => apriRadialeNelPrototipo(page, "simple"),
      // Con la tastiera: le voci del prototipo stanno sotto la tavola per il puntatore
      // (lo sceglie l'angolo, `svrHot`), e un clic sopra colpisce la tavola.
      gesto: async (page) => {
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("Enter");
      },
      attende: ".svr-flash",
    },
    app: {
      scena: "draw-open",
      prepara: (page) => apriRadialeNellApp(page, "simple"),
      gesto: async (page) => {
        await page.focus('.draw-radial [data-direction="e"]');
        await page.keyboard.press("Enter");
      },
      attende: ".draw-radial-flash",
    },
    elementi: [
      { id: "bolla", moti: ["pieno"], prototipo: ".svr-keep .svr-bub", app: ".draw-radial-keep .draw-radial-bub", proprieta: ["geometria", "opacity"] },
      { id: "bagliore", moti: ["pieno"], prototipo: ".svr-keep .svr-bloom", app: ".draw-radial-keep .draw-radial-bloom", proprieta: ["geometria", "opacity"] },
      { id: "immagine", moti: ["pieno"], prototipo: ".svr-at.svr-ghost:not(.svr-keep)", app: ".draw-radial-ghost", proprieta: ["opacity"] },
      { id: "pillola", prototipo: ".svr-flash", app: ".draw-radial-flash", proprieta: ["geometria", "opacity"] },
    ],
  },
];
export const DA_COPRIRE_ANIMAZIONI = [];
