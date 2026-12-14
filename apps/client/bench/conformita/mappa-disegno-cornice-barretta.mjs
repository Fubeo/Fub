// La mappa di conformità della barretta del Semplice (T13 del piano
// `piano/cornice-disegno`): `.svx-bar` del simulatore contro `.draw-barretta`
// dell'app, con i suoi pulsanti e il separatore, con qualcosa di scelto.
// Nel simulatore si sceglie tutto (Ctrl A); nell'app un clic sul centro di
// una forma. Le voci possono essere diverse (una forma sola ha anche
// «Punti»): si confrontano la barretta, il primo pulsante e il separatore.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-barretta   → disegno-cornice-barretta.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-barretta
//   npm run bench:animazioni -- --prototipo=disegno-cornice-barretta
import { A, P, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("barretta");

async function scegliNelPrototipo(page) {
  await page.keyboard.press("v");
  await page.keyboard.press("Control+a");
}

async function apriPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "simple", modo: "modifica" });
}

/// Nell'app: il Semplice dal menu della banda (il banco parte dal Completo) e
/// la Selezione.
const FORMA = `${A} .draw-surface :is(rect, ellipse)[data-scene-id]`;
async function sempliceNellApp(page) {
  await page.waitForSelector('.draw-banda:not([hidden]) [data-banda="space"]');
  await page.click('.draw-banda [data-banda="space"]');
  await page.click("#context-menu [role='menuitemradio']:has-text('Semplice')");
  await page.waitForSelector("#context-menu", { state: "hidden" });
  await page.keyboard.press("v");
}
async function scegliNellApp(page) {
  const forma = await page.locator(FORMA).first().boundingBox();
  if (!forma) throw new Error("nel disegno del banco non c'è una forma da scegliere");
  await page.mouse.click(forma.x + forma.width / 2, forma.y + forma.height / 2);
}

export const VISTE = {
  barretta: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await apriPrototipo(page);
        await scegliNelPrototipo(page);
        await page.waitForSelector(`${P} .svx-bar:not([hidden])`, { timeout: 5000 });
      },
    },
    app: {
      scena: "draw-open",
      prepara: async (page) => {
        await sempliceNellApp(page);
        await scegliNellApp(page);
        await page.waitForSelector(`${A} .draw-barretta:not([hidden])`, { timeout: 5000 });
      },
    },
  },
};

const BARRA = ["position", "z-index", "display", "align-items", "gap", "padding", "border-radius", "background-color", "box-shadow"];
const PULSANTE = ["width", "height", "padding", "border-radius", "background-color", "color"];
const SEPARATORE = ["width", "height", "margin", "background-color"];

export const PEZZI = [
  { id: "barretta.barra", vista: "barretta", prototipo: `${P} .svx-bar`, app: `${A} .draw-barretta`, proprieta: BARRA },
  { id: "barretta.pulsante", vista: "barretta", prototipo: `${P} .svx-bar .svx-bb`, app: `${A} .draw-barretta .draw-barretta-btn`, proprieta: PULSANTE },
  { id: "barretta.separatore", vista: "barretta", prototipo: `${P} .svx-bar .svx-bsep`, app: `${A} .draw-barretta .draw-barretta-sep`, proprieta: SEPARATORE },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
export const DA_COPRIRE = [];

/// L'entrata: opacità da 0 e 4 px più in basso, in 140 ms.
export const ANIMAZIONI = [
  {
    id: "barretta.entrata",
    stati: ["chiaro-1280", "scuro-1280"],
    prototipo: {
      prepara: apriPrototipo,
      gesto: scegliNelPrototipo,
      attende: `${P} .svx-bar:not([hidden])`,
    },
    app: {
      scena: "draw-open",
      prepara: sempliceNellApp,
      gesto: scegliNellApp,
      attende: `${A} .draw-barretta:not([hidden])`,
    },
    elementi: [
      { id: "barra", prototipo: `${P} .svx-bar`, app: `${A} .draw-barretta`, proprieta: ["opacity", "transform"] },
    ],
  },
];
export const DA_COPRIRE_ANIMAZIONI = [];
