// La mappa di conformità della veste dei pannelli del disegno (T22 del piano
// `piano/cornice-disegno`): le righe dei Livelli (`.tree-row.svl`, `.svo` →
// `.draw-object`) e della Storia (`.svh`, `.svh-dot` → `.draw-history-row`,
// `.draw-history-glyph`). Nel simulatore i pannelli stanno nella barra destra
// (`__fub.drawer("inspector")`, scheda «Disegno»); nell'app si aprono dai loro
// bottoni (`aria-controls`) e stanno nel foglio dei pannelli (`.draw-sheet`), fuori dal riquadro. La storia ha due passi, uno disfatto: la riga di
// adesso, una dopo (`.svh-fut` → `[data-ahead]`) e quella d'origine.
// Le righe si leggono col puntatore fine, cioè a 26 px come nella barra destra.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-pannelli   → disegno-cornice-pannelli.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-pannelli
import { A, P, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("pannelli");

/// Due spostamenti con le frecce, poi Annulla: un passo fatto, uno disfatto.
async function dueSpostamenti(page) {
  await page.keyboard.press("Control+a");
  // Più di mezzo secondo fra i due: l'app unisce in un passo gli spostamenti
  // piccoli e vicini.
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(700);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+z");
}

const B = '.insp-stack';

export const VISTE = {
  pannelli: {
    stati: ["chiaro-1280", "scuro-1280"],
    prototipo: {
      prepara: async (page) => {
        await apriNelPrototipo(page, { spazio: "full", modo: "modifica" });
        await dueSpostamenti(page);
        await page.evaluate(() => window.__fub?.drawer?.("inspector", true));
        await page.waitForSelector(`${B} .box[data-box="svg-storia"] .svh[aria-current="step"]`, { timeout: 5000 });
        await page.mouse.move(0, 0);
      },
    },
    app: {
      scena: "draw-open",
      prepara: async (page) => {
        const tavola = await page.locator(`${A} .draw-surface`).first().boundingBox();
        if (tavola) await page.mouse.click(tavola.x + 8, tavola.y + 8);
        await dueSpostamenti(page);
        await page.evaluate((a) => {
          for (const cls of ["draw-objects", "draw-history", "draw-properties"]) {
            const panel = document.querySelector(`.${cls}`);
            if (panel?.hidden && panel.id) document.querySelector(`[aria-controls="${panel.id}"]`)?.click();
          }
        }, A);
        await page.waitForSelector(`.draw-history-row[aria-current="step"]`, { timeout: 5000 });
        await page.mouse.move(0, 0);
      },
    },
  },
  // I numeri del Design nel Semplice: nel Completo col motore il Design ha le
  // sezioni del motore, e i numeri di Fub (posto, misure) vi si nascondono.
  design: {
    stati: ["chiaro-1280", "scuro-1280"],
    prototipo: {
      prepara: async (page) => {
        await apriNelPrototipo(page, { spazio: "simple", modo: "modifica" });
        await page.keyboard.press("v");
        await page.keyboard.press("Control+a");
        await page.evaluate(() => window.__fub?.drawer?.("inspector", true));
        await page.waitForSelector(`${B} .box[data-box="svg-design"] .svd-step`, { timeout: 5000 });
        await page.mouse.move(0, 0);
      },
    },
    app: {
      scena: "draw-open",
      prepara: async (page) => {
        await page.waitForSelector('.draw-banda:not([hidden]) [data-banda="space"]');
        await page.click('.draw-banda [data-banda="space"]');
        await page.click("#context-menu [role='menuitemradio']:has-text('Semplice')");
        await page.waitForSelector("#context-menu", { state: "hidden" });
        await page.keyboard.press("v");
        const forma = await page.locator(`${A} .draw-surface :is(rect, ellipse)[data-scene-id]`).first().boundingBox();
        if (!forma) throw new Error("nel disegno del banco non c'è una forma da scegliere");
        await page.mouse.click(forma.x + forma.width / 2, forma.y + forma.height / 2);
        await page.evaluate(() => {
          const panel = document.querySelector(".draw-properties");
          if (panel?.hidden && panel.id) document.querySelector(`[aria-controls="${panel.id}"]`)?.click();
        });
        await page.waitForSelector(".draw-properties-step:visible", { timeout: 5000 });
        await page.mouse.move(0, 0);
      },
    },
  },
};

const RIGA = ["display", "align-items", "gap", "height", "padding-left", "padding-right", "border-radius", "color", "font-size", "font-weight", "background-color"];
const NOME = ["color", "font-size", "text-overflow", "white-space", "overflow"];
const PALLINO = ["width", "height", "border-radius", "background-color", "box-shadow", "margin-left", "margin-right"];

export const PEZZI = [
  { id: "livelli.livello", vista: "pannelli", prototipo: `${B} .tree-row.svl[data-layer]`, app: `.draw-objects-tree > .draw-object:not([aria-selected])`, proprieta: RIGA },
  { id: "livelli.oggetto", vista: "pannelli", prototipo: `${B} .tree-row.svo`, app: `.draw-objects-tree > .draw-object[aria-selected]`, proprieta: RIGA.filter((p) => p !== "background-color") },
  { id: "livelli.nome", vista: "pannelli", prototipo: `${B} .tree-row.svo > .row-name`, app: `.draw-objects-tree > .draw-object[aria-selected] > .row-name`, proprieta: NOME },
  { id: "storia.adesso", vista: "pannelli", prototipo: `${B} .svh[aria-current="step"]`, app: `.draw-history-row[aria-current="step"]`, proprieta: RIGA },
  { id: "storia.adesso.pallino", vista: "pannelli", prototipo: `${B} .svh[aria-current="step"] .svh-dot`, app: `.draw-history-row[aria-current="step"] .draw-history-glyph`, proprieta: PALLINO },
  { id: "storia.dopo", vista: "pannelli", prototipo: `${B} .svh.svh-fut`, app: `.draw-history-row[data-ahead]`, proprieta: RIGA },
  { id: "storia.dopo.nome", vista: "pannelli", prototipo: `${B} .svh.svh-fut > .row-name`, app: `.draw-history-row[data-ahead] > .row-name`, proprieta: ["color", "opacity", "font-size"] },
  { id: "storia.dopo.pallino", vista: "pannelli", prototipo: `${B} .svh.svh-fut .svh-dot`, app: `.draw-history-row[data-ahead] .draw-history-glyph`, proprieta: PALLINO },
];

PEZZI.push(
  { id: "design.nome", vista: "pannelli", prototipo: `${B} .box[data-box="svg-design"] .svd-f > label`, app: `.draw-properties-label`, proprieta: ["color", "font-size", "padding-left"] },
  { id: "design.titolo", vista: "pannelli", prototipo: `${B} .svd-head b`, app: `.draw-properties-title`, proprieta: ["font-size", "font-weight"] },
  { id: "design.campo", vista: "design", prototipo: `${B} .box[data-box="svg-design"] .set-step.svd-step`, app: `.setting-step.draw-properties-step`, proprieta: ["display", "align-items", "gap", "height", "padding-top", "padding-left", "border-radius", "background-color", "box-shadow", "opacity"] },
  { id: "design.campo.numero", vista: "design", prototipo: `${B} .box[data-box="svg-design"] .svd-step .st-v`, app: `.draw-properties-step > .setting-step-input`, proprieta: ["color", "font-size", "font-weight", "text-align", "background-color", "box-shadow"] },
  { id: "design.campo.pulsante", vista: "design", prototipo: `${B} .box[data-box="svg-design"] .svd-step .st-b`, app: `.draw-properties-step > .setting-step-btn`, proprieta: ["width", "height", "border-radius", "color", "background-color"] },
);

export const DA_COPRIRE = [];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
