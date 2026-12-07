// La mappa di conformità e animazioni dell'anteprima della versione nella
// pagina e del confronto a blocchi (`piano/cronologia-albero`, T10).
import { PROTOTIPO as CORNICE, STATI, TRADUZIONE, TRADUZIONI } from "./cornice/comuni.mjs";

export const PROTOTIPO = {
  ...CORNICE,
  nome: "cronologia-anteprima",
  ramo: "piano/cronologia-albero",
  file: "PLAN-ui/fub-simulatore.html",
  radice: "#app",
};

export { STATI, TRADUZIONE, TRADUZIONI };

const LARGHI = ["chiaro-1100", "scuro-1100"];

async function apriAnteprimaPrototipo(page) {
  await page.evaluate(() => {
    window.__fub?.drawer?.("inspector", true);
  });
  await page.waitForSelector('.box[data-box="cronologia"] .hrow:not([data-head]):not(.more)');
  // Clicca una versione storica lontana dalla testa (con blocchi aggiunti,
  // modificati e rimossi rispetto ad adesso, come `swap` o `v5`).
  const row = page.locator('.box[data-box="cronologia"] .hrow:not([data-head]):not(.more)').nth(3);
  await row.click();
  await page.waitForSelector('.pane[data-focus] .sheet-banner:not([hidden])');
}

async function apriConfrontoPrototipo(page) {
  await page.evaluate(() => {
    window.__fub?.drawer?.("inspector", true);
    // Modifica un paragrafo e ne toglie un secondo dalla nota viva, poi
    // registra una versione: nel confronto con una versione precedente
    // compaiono insieme dif-add, dif-chg e dif-del.
    const ps = [...document.querySelectorAll('#blocks > .blk[data-t="p"]')];
    const first = ps[0]?.querySelector(".bc");
    if (first) first.textContent = `${first.textContent} (rivisto)`;
    if (ps[1]) ps[1].remove();
    window.__fub?.commit?.();
  });
  await page.waitForSelector('.box[data-box="cronologia"] .hrow:not([data-head]):not(.more)');
  const row = page.locator('.box[data-box="cronologia"] .hrow:not([data-head]):not(.more)').nth(4);
  await row.click();
  await page.waitForSelector('.pane[data-focus] .sheet-banner:not([hidden])');
  await page.click('.pane[data-focus] .sheet-banner [data-hcmp]');
  await page.waitForSelector('.pane[data-focus] .win-b .blk.dif-add');
  await page.waitForSelector('.pane[data-focus] .win-b .blk.dif-chg');
  await page.waitForSelector('.pane[data-focus] .win-b .blk.dif-del');
}

export const VISTE = {
  /// Anteprima di una versione nella pagina, con la banda superiore.
  anteprima: {
    stati: LARGHI,
    prototipo: { prepara: apriAnteprimaPrototipo },
    app: {
      scena: "cronologia-anteprima",
      prepara: async (page) => {
        await page.waitForSelector(".pane.focus .preview-banner");
        await page.mouse.move(0, 0);
      },
    },
  },
  /// Confronto a blocchi con adesso: segni aggiunti, modificati e rimossi.
  confronto: {
    stati: LARGHI,
    prototipo: { prepara: apriConfrontoPrototipo },
    app: {
      scena: "cronologia-confronto",
      prepara: async (page) => {
        await page.waitForSelector(".pane.focus .version-preview-page .dif-add");
        await page.waitForSelector(".pane.focus .version-preview-page .dif-del > .dif-gone");
        await page.mouse.move(0, 0);
      },
    },
  },
};

export const PEZZI = [
  {
    id: "cronologia.banda",
    vista: "anteprima",
    prototipo: ".pane[data-focus] .sheet-banner",
    app: ".pane.focus .preview-banner",
    proprieta: ["height", "border-radius", "background-color", "color", "font-size", "padding-left", "padding-right", "gap"],
  },
  {
    id: "cronologia.banda-confronta",
    vista: "anteprima",
    prototipo: ".pane[data-focus] .sheet-banner .bb[data-hcmp]",
    app: '.pane.focus .preview-banner-btn[data-action="toggle"]',
    proprieta: ["height", "border-radius", "font-weight", "color", "gap"],
  },
  {
    id: "cronologia.banda-ripristina",
    vista: "anteprima",
    prototipo: ".pane[data-focus] .sheet-banner .bb.primary",
    app: ".pane.focus .preview-banner-btn.is-primary",
    proprieta: ["height", "border-radius", "background-color", "color", "font-weight"],
  },
  {
    id: "cronologia.banda-chiudi",
    vista: "anteprima",
    prototipo: ".pane[data-focus] .sheet-banner .bb[data-hclose]",
    app: '.pane.focus .preview-banner-btn[data-action="close"]',
    proprieta: ["width", "height", "border-radius", "color"],
  },
  {
    id: "cronologia.dif-add",
    vista: "confronto",
    prototipo: ".pane[data-focus] .win-b .blk.dif-add",
    app: ".pane.focus .version-preview-page .dif-add",
    proprieta: ["background-color", "box-shadow", "margin-left", "padding-left", "border-radius"],
  },
  {
    id: "cronologia.dif-chg",
    vista: "confronto",
    prototipo: ".pane[data-focus] .win-b .blk.dif-chg",
    app: ".pane.focus .version-preview-page .dif-chg",
    proprieta: ["background-color", "box-shadow", "margin-left", "padding-left", "border-radius"],
  },
  {
    id: "cronologia.dif-del",
    vista: "confronto",
    prototipo: ".pane[data-focus] .win-b .blk.dif-del",
    app: ".pane.focus .version-preview-page .dif-del",
    proprieta: ["background-color", "box-shadow", "margin-left", "padding-left", "border-radius"],
  },
  {
    id: "cronologia.dif-gone",
    vista: "confronto",
    prototipo: ".pane[data-focus] .win-b .blk.dif-del .bc",
    app: ".pane.focus .version-preview-page .dif-del > .dif-gone",
    proprieta: ["text-decoration-line", "text-decoration-color", "opacity"],
  },
];

export const DA_COPRIRE = [];

export const ANIMAZIONI = [
  /// L'entrata della banda superiore e della pagina all'apertura di una versione.
  {
    id: "cronologia.anteprima.entrata",
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await page.evaluate(() => {
          window.__fub?.drawer?.("inspector", true);
        });
        await page.waitForSelector('.box[data-box="cronologia"] .hrow:not([data-head]):not(.more)');
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        await page.locator('.box[data-box="cronologia"] .hrow:not([data-head]):not(.more)').first().click();
      },
      attende: ".pane[data-focus] .sheet-banner:not([hidden])",
    },
    app: {
      scena: "cronologia-albero",
      prepara: async (page) => {
        await page.waitForSelector('#right-pane .box[data-box="history"] .history-row:not([data-head]):not(.is-folded)');
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        await page.locator('#right-pane .box[data-box="history"] .history-row:not([data-head]):not(.is-folded)').first().click();
      },
      attende: ".pane.focus .preview-banner",
    },
    elementi: [
      {
        id: "banda",
        prototipo: ".pane[data-focus] .sheet-banner:not([hidden])",
        app: ".pane.focus .preview-banner",
        proprieta: ["geometria", "opacity"],
      },
      {
        id: "pagina",
        prototipo: ".pane[data-focus] .win-b .page",
        app: ".pane.focus .version-preview-page",
        proprieta: ["geometria", "opacity"],
      },
    ],
  },
];

export const DA_COPRIRE_ANIMAZIONI = [];
