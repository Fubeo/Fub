// La mappa di conformità delle pillole dei file aperti (`piano/cornice-finestra`, T10):
// la fila `.ph-tabs`, la pillola a riposo, la pillola attiva e la × di chiusura,
// nelle due modalità (`data-tabs="head"` aperte dal numero e `data-tabs="tabs"` sempre aperte).
import { STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-pillole");
export { STATI, TRADUZIONE, TRADUZIONI };

async function apriSecondaNotaApp(page) {
  const closedSide = await page.evaluate(() => document.getElementById("app")?.dataset.sidebar === "closed" || getComputedStyle(document.getElementById("sidebar")).display === "none");
  if (closedSide) {
    await page.click('#views-ribbon button[aria-pressed]');
    await page.waitForSelector("#file-list .tree-row");
  } else {
    await page.waitForSelector("#file-list .tree-row");
  }
  const closed = page.locator('#file-list li[role="treeitem"][aria-expanded="false"] > .tree-row .chevron').first();
  if (await closed.count()) {
    await closed.click();
    await page.waitForSelector('#file-list li[role="treeitem"][aria-expanded="true"]');
  }
  const target = page.locator('#file-list li[role="treeitem"]:not([aria-expanded]):not([aria-selected="true"]) > .tree-row').first();
  await target.click();
  await page.waitForFunction(() => document.querySelectorAll(".pane[data-focus] .ph-tabs .tab-entry").length >= 2);
}

export const VISTE = {
  /// Modalità `head`: chiuse di serie, si aprono cliccando `.ph-count`.
  "pillole-head": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await page.click(".pane[data-focus] .ph-count");
        await page.mouse.move(0, 0);
        await page.waitForSelector(".pane[data-focus] .pane-head[data-pills] .ph-tab");
      },
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await apriSecondaNotaApp(page);
        await page.click(".pane[data-focus] .ph-count");
        await page.mouse.move(0, 0);
        await page.waitForSelector(".pane[data-focus] .pane-head[data-pills] .ph-tabs .tab-entry");
      },
    },
  },
  /// Modalità `tabs`: sempre aperte con `:root[data-tabs="tabs"]`.
  "pillole-tabs": {
    stati: ["chiaro-1100", "scuro-1100"],
    prototipo: {
      prepara: async (page) => {
        await page.click(".pane[data-focus] .ph-count");
        await page.mouse.move(0, 0);
        await page.waitForSelector(".pane[data-focus] .pane-head[data-pills] .ph-tab");
      },
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await apriSecondaNotaApp(page);
        await page.evaluate(() => {
          document.documentElement.dataset.tabs = "tabs";
          window.dispatchEvent(new CustomEvent("fub:chrome-prefs"));
        });
        await page.waitForSelector(".pane[data-focus] .pane-head[data-pills] .ph-tabs .tab-entry");
      },
    },
  },
};

export const PEZZI = [
  {
    id: "pillole.fila",
    vista: "pillole-head",
    prototipo: ".pane[data-focus] .pane-head[data-pills] .ph-tabs",
    app: ".pane[data-focus] .pane-head[data-pills] .ph-tabs",
    proprieta: ["display", "align-items", "gap", "height", "margin-left"],
  },
  {
    id: "pillole.voce",
    vista: "pillole-head",
    prototipo: '.pane[data-focus] .ph-tab[aria-selected="false"]',
    app: '.pane[data-focus] .ph-tabs .tab-entry:has(> .tab[aria-selected="false"])',
    proprieta: ["height", "border-radius", "background-color", "color", "font-size"],
  },
  {
    id: "pillole.attiva",
    vista: "pillole-head",
    prototipo: '.pane[data-focus] .ph-tab[aria-selected="true"]',
    app: '.pane[data-focus] .ph-tabs .tab-entry:has(> .tab[aria-selected="true"])',
    proprieta: ["height", "border-radius", "background-color", "color", "font-weight"],
  },
  {
    id: "pillole.chiudi",
    vista: "pillole-head",
    prototipo: ".pane[data-focus] .ph-tab .ph-tx",
    app: ".pane[data-focus] .ph-tabs .tab-close",
    proprieta: ["width", "height", "border-radius", "background-color", "color", "opacity"],
  },
  {
    id: "pillole.tabs.attiva",
    vista: "pillole-tabs",
    prototipo: '.pane[data-focus] .ph-tab[aria-selected="true"]',
    app: '.pane[data-focus] .ph-tabs .tab-entry:has(> .tab[aria-selected="true"])',
    proprieta: ["height", "border-radius", "background-color", "color", "font-weight"],
  },
];

export const DA_COPRIRE = [];
