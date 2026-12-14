// La mappa di conformità dello spostare comodo nel Semplice (T5 del piano
// `piano/cornice-disegno`): la pastiglia `.svz-pill` e il suggerimento
// `.svz-hint` del simulatore contro `.draw-move-pill` e `.draw-move-hint`
// dell'app, a metà di un trascinamento della selezione, senza e con Alt.
// Nel simulatore si sceglie tutto (Ctrl A) e si trascina dal centro della
// cornice di selezione; nell'app si trascina una forma dal suo centro. Il
// tasto resta premuto mentre si legge.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-sposta   → disegno-cornice-sposta.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-sposta
import { A, P, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("sposta");

/// Trascina dal centro di `cornice` di 40 e 25 px in quattro passi e lascia
/// il tasto premuto; con `alt` tiene Alt e muove ancora, perché il
/// suggerimento cambia al movimento.
async function trascinaDa(page, cornice, pastiglia, alt) {
  const box = await page.locator(cornice).first().boundingBox();
  if (!box) throw new Error(`non c'è niente da trascinare (${cornice})`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let passo = 1; passo <= 4; passo += 1) await page.mouse.move(x + passo * 10, y + passo * 6.25);
  if (alt) {
    await page.keyboard.down("Alt");
    await page.mouse.move(x + 41, y + 25);
  }
  await page.waitForSelector(`${pastiglia}:not([hidden])`, { timeout: 5000 });
}

async function spostaNelPrototipo(page, alt) {
  await apriNelPrototipo(page, { spazio: "simple", modo: "modifica" });
  await page.keyboard.press("v");
  await page.keyboard.press("Control+a");
  await page.waitForSelector(`${P} .svv-sel`, { timeout: 5000 });
  await trascinaDa(page, `${P} .svv-sel`, `${P} .svz-pill`, alt);
}

/// Nell'app: il Semplice dal menu della banda (il banco parte dal Completo),
/// la Selezione, poi si trascina una forma del disegno del banco dal suo
/// centro (un clic in alto a sinistra cadrebbe sull'astuccio degli strumenti).
const FORMA = `${A} .draw-surface :is(rect, ellipse)[data-scene-id]`;
async function spostaNellApp(page, alt) {
  await page.waitForSelector('.draw-banda:not([hidden]) [data-banda="space"]');
  await page.click('.draw-banda [data-banda="space"]');
  await page.click("#context-menu [role='menuitemradio']:has-text('Semplice')");
  await page.waitForSelector("#context-menu", { state: "hidden" });
  const forma = await page.locator(FORMA).first().boundingBox();
  if (!forma) throw new Error("nel disegno del banco non c'è una forma da spostare");
  await page.mouse.click(forma.x + forma.width / 2, forma.y + forma.height / 2);
  await page.keyboard.press("v");
  await trascinaDa(page, FORMA, `${A} .draw-move-pill`, alt);
}

export const VISTE = {
  sposta: {
    stati: TUTTI,
    prototipo: { prepara: (page) => spostaNelPrototipo(page, false) },
    app: { scena: "draw-open", prepara: (page) => spostaNellApp(page, false) },
  },
  "sposta-alt": {
    stati: TUTTI,
    prototipo: { prepara: (page) => spostaNelPrototipo(page, true) },
    app: { scena: "draw-open", prepara: (page) => spostaNellApp(page, true) },
  },
};

const PASTIGLIA = ["position", "z-index", "translate", "padding", "border-radius", "background-color", "color", "font-size", "font-weight", "line-height", "font-family", "font-variant-numeric", "white-space", "pointer-events"];
const SUGGERIMENTO = ["position", "z-index", "top", "translate", "display", "align-items", "gap", "padding", "border-radius", "background-color", "box-shadow", "color", "font-size", "font-weight", "line-height", "font-family", "white-space", "pointer-events"];
const TASTO = ["padding", "border-radius", "background-color", "font-size", "font-weight", "line-height", "font-family"];
const TENUE = ["color"];

const pezzi = (vista) => [
  { id: `${vista}.pastiglia`, vista, prototipo: `${P} .svz-pill`, app: `${A} .draw-move-pill`, proprieta: PASTIGLIA },
  { id: `${vista}.suggerimento`, vista, prototipo: `${P} .svz-hint`, app: `${A} .draw-move-hint`, proprieta: SUGGERIMENTO },
  { id: `${vista}.tasto`, vista, prototipo: `${P} .svz-hint kbd`, app: `${A} .draw-move-hint kbd`, proprieta: TASTO },
  { id: `${vista}.tenue`, vista, prototipo: `${P} .svz-hint span`, app: `${A} .draw-move-hint span`, proprieta: TENUE },
];

export const PEZZI = [...pezzi("sposta"), ...pezzi("sposta-alt")];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
export const DA_COPRIRE = [];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
