// La mappa di conformità del vassoio del disegno (T6 del piano
// `piano/cornice-disegno`): la camera della barra in alto (`.svv-cam`,
// `svg-view.js` 179–182) e il riquadro dello zoom che apre la percentuale
// (`svvZoomPop`, `svg-view.js` 292–316) contro `.svv-cam` e `.draw-zoom-pop`
// dell'app, con la barra fluttuante. L'animazione: il riquadro che entra con la
// molla `snap`.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-vassoio   → disegno-cornice-vassoio.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-vassoio
//   npm run bench:animazioni -- --prototipo=disegno-cornice-vassoio
import { A, P, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("vassoio");

const apriPrototipo = (page) => apriNelPrototipo(page, { spazio: "simple", modo: "modifica" });
const zoomNelPrototipo = async (page) => {
  // Un clic col puntatore (`detail: 1`) dato all'elemento: nel banco delle animazioni
  // la fascia del foglio, nascosta, prende il clic alle coordinate.
  await page.locator(`${P} .svv-bar [data-svv="zoom"]`).evaluate((b) => b.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
  await page.waitForSelector(`${P} .pdv-zp.svz`, { timeout: 5000 });
};
const zoomNellApp = async (page) => {
  await page.waitForSelector(`${A} .svv-cam [data-svv="zoom"]`, { timeout: 10000 });
  await page.locator(`${A} .svv-cam [data-svv="zoom"]`).evaluate((b) => b.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
  await page.waitForSelector(`${A} .draw-zoom-pop`, { timeout: 5000 });
};

export const VISTE = {
  camera: {
    stati: TUTTI,
    prototipo: { prepara: apriPrototipo },
    app: { scena: "draw-barra" },
  },
  riquadro: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await apriPrototipo(page);
        await zoomNelPrototipo(page);
        await page.waitForTimeout(400);
      },
    },
    app: {
      scena: "draw-barra",
      prepara: async (page) => {
        await zoomNellApp(page);
        await page.waitForTimeout(400);
      },
    },
  },
};

const ZP = `${P} .pdv-zp.svz`;
const ZA = `${A} .draw-zoom-pop`;
const RIQUADRO = ["width", "display", "flex-direction", "gap", "padding", "border-radius", "background-color", "box-shadow"];
const RIGA = ["height", "display", "gap", "padding", "border-radius", "color", "font-size", "background-color"];
/// A 700 px la barra è stretta (`data-svb-slim`, `svg-barra.css` 87–96): Rimpicciolisci,
/// Ingrandisci e il loro separatore si nascondono, nel prototipo come nell'app.
const LARGHI = ["chiaro-1280", "scuro-1280"];
const BOTTONE = ["width", "height", "border-radius", "color", "background-color"];

export const PEZZI = [
  { id: "camera", vista: "camera", prototipo: `${P} .svv-bar .svv-cam`, app: `${A} .svv-cam`, proprieta: ["display", "align-items", "gap"] },
  { id: "camera.rimpicciolisci", vista: "camera", prototipo: `${P} .svv-cam [data-svv="out"]`, app: `${A} .svv-cam [data-svv="out"]`, proprieta: BOTTONE, stati: LARGHI },
  { id: "camera.livello", vista: "camera", prototipo: `${P} .svv-cam .pdv-zoom`, app: `${A} .svv-cam .pdv-zoom`, proprieta: ["height", "padding", "border-radius", "color", "font-size", "font-weight", "font-variant-numeric"] },
  { id: "sorgente-accanto", vista: "camera", prototipo: `${P} .svv-bar > button.svv-split`, app: `${A} .draw-header > button.svv-split`, proprieta: ["display", "height", "border-radius", "color"], stati: LARGHI },
  { id: "camera.separatore", vista: "camera", prototipo: `${P} .svv-cam .gsep`, app: `${A} .svv-cam .gsep`, proprieta: ["width", "height", "margin", "background-color"], stati: LARGHI },
  { id: "riquadro", vista: "riquadro", prototipo: ZP, app: ZA, proprieta: RIQUADRO },
  { id: "riquadro.adatta", vista: "riquadro", prototipo: `${ZP} [data-zm="fit"]`, app: `${ZA} [data-zm="fit"]`, proprieta: RIGA },
  { id: "riquadro.adatta-icona", vista: "riquadro", prototipo: `${ZP} [data-zm="fit"] > .ico`, app: `${ZA} [data-zm="fit"] > .ico`, proprieta: ["width", "height", "color"] },
  { id: "riquadro.adatta-tasto", vista: "riquadro", prototipo: `${ZP} [data-zm="fit"] > kbd`, app: `${ZA} [data-zm="fit"] > kbd`, proprieta: ["color", "font-size", "font-weight", "font-family"] },
  { id: "riquadro.inquadra-spenta", vista: "riquadro", prototipo: `${ZP} [data-zm="sel"]`, app: `${ZA} [data-zm="sel"]`, proprieta: ["opacity", "pointer-events", "color"] },
  { id: "riquadro.linea", vista: "riquadro", prototipo: `${ZP} .pdv-zh`, app: `${ZA} .pdv-zh`, proprieta: ["height", "margin", "background-color"] },
  { id: "riquadro.misure", vista: "riquadro", prototipo: `${ZP} .pdv-zr`, app: `${ZA} .pdv-zr`, proprieta: ["display", "align-items", "gap"] },
  { id: "riquadro.misura", vista: "riquadro", prototipo: `${ZP} [data-zto="25"]`, app: `${ZA} [data-zto="25"]`, proprieta: ["height", "border-radius", "color", "font-size", "font-variant-numeric", "background-color"] },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
export const DA_COPRIRE = [];

/// L'entrata del riquadro: opacità da 0, 5 px più su, scala da 0,96, molla `snap`.
export const ANIMAZIONI = [
  {
    id: "riquadro.entrata",
    stati: ["chiaro-1280", "scuro-1280"],
    prototipo: { prepara: apriPrototipo, gesto: zoomNelPrototipo, attende: ZP },
    app: { scena: "draw-barra", gesto: zoomNellApp, attende: ZA },
    elementi: [{ id: "riquadro", prototipo: ZP, app: ZA, proprieta: ["opacity", "geometria"] }],
  },
];
export const DA_COPRIRE_ANIMAZIONI = [];
