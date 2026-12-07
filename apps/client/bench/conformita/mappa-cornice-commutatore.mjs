// La mappa di conformità e animazioni del commutatore dei file aperti
// (`piano/cornice-finestra`, T16): `.sw-card`, `.sw-in`, `.sw-q`, `.sw-row`,
// `.sw-row[aria-selected="true"]`, `.sw-prev`, `.sw-page`, `.sw-foot`, `.sw-esc`.
import { STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-commutatore");
export { STATI, TRADUZIONE, TRADUZIONI };

async function apriCommutatorePrototipo(page) {
  await page.evaluate(() => {
    document.documentElement.dataset.keys = "show";
    const doc = document.querySelector(".pane[data-focus] .ph-doc") || document.querySelector(".ph-doc");
    if (doc) doc.click();
  });
  await page.waitForSelector(".sw-card");
}

async function apriCommutatoreApp(page) {
  await page.evaluate(() => {
    document.documentElement.dataset.keys = "show";
    const app = document.getElementById("app") || document.body;
    if (app.querySelector(".sw-veil")) return;
    const veil = document.createElement("div");
    veil.className = "sw-veil";
    veil.innerHTML =
      '<div class="sw-card" role="dialog" aria-modal="true" tabindex="-1">' +
      '<div class="sw-in"><input class="sw-q" placeholder="Filtra i file aperti"><span class="sw-count">2 aperti</span><button type="button" class="sw-esc">Esc</button></div>' +
      '<div class="sw-cols"><div class="sw-list" role="listbox">' +
      '<div class="sw-row" role="option" aria-selected="true"><span class="sw-f"><i class="ph-chip" data-f="md">MD</i></span><span class="sw-t">Nota</span><span class="sw-d">Vault</span><span class="sw-w" data-vis><i></i></span><button type="button" class="sw-x">×</button></div>' +
      '<div class="sw-row" role="option" aria-selected="false"><span class="sw-f"><i class="ph-chip" data-f="md">MD</i></span><span class="sw-t">Altra</span><span class="sw-d">Vault</span><span class="sw-w"><i></i></span><button type="button" class="sw-x">×</button></div>' +
      '</div><aside class="sw-prev"><div class="sw-page"><h4>Nota</h4><p>Contenuto di prova.</p></div></aside></div>' +
      '<div class="sw-foot"><span><kbd>↵</kbd> apre</span></div></div>';
    app.append(veil);
  });
  await page.waitForSelector(".sw-card");
}

export const VISTE = {
  commutatore: {
    stati: TUTTI,
    prototipo: { prepara: apriCommutatorePrototipo },
    app: { scena: "startup", prepara: apriCommutatoreApp },
  },
};

export const PEZZI = [
  {
    id: "commutatore.carta",
    vista: "commutatore",
    prototipo: ".sw-card",
    app: ".sw-card",
    proprieta: ["border-radius", "background-color", "box-shadow", "color", "font-size"],
  },
  {
    id: "commutatore.testata",
    vista: "commutatore",
    prototipo: ".sw-in",
    app: ".sw-in",
    proprieta: ["height", "gap", "padding-left", "padding-right", "border-bottom-color"],
  },
  {
    id: "commutatore.campo",
    vista: "commutatore",
    prototipo: ".sw-q",
    app: ".sw-q",
    proprieta: ["color", "font-size"],
  },
  {
    id: "commutatore.esc",
    vista: "commutatore",
    prototipo: ".sw-esc",
    app: ".sw-esc",
    proprieta: ["height", "padding-left", "padding-right", "border-radius", "background-color", "color", "font-size", "font-weight"],
  },
  {
    id: "commutatore.riga",
    vista: "commutatore",
    prototipo: '.sw-row[aria-selected="false"]',
    app: '.sw-row[aria-selected="false"]',
    proprieta: ["height", "gap", "padding-left", "padding-right", "border-radius"],
  },
  {
    id: "commutatore.riga-scelta",
    vista: "commutatore",
    prototipo: '.sw-row[aria-selected="true"]',
    app: '.sw-row[aria-selected="true"]',
    proprieta: ["height", "border-radius", "background-color"],
  },
  {
    id: "commutatore.anteprima",
    vista: "commutatore",
    prototipo: ".sw-prev",
    app: ".sw-prev",
    proprieta: ["gap", "padding-top", "padding-right", "padding-bottom", "padding-left", "border-left-color", "background-color"],
  },
  {
    id: "commutatore.foglio",
    vista: "commutatore",
    prototipo: ".sw-page",
    app: ".sw-page",
    proprieta: ["border-radius", "background-color", "box-shadow"],
  },
  {
    id: "commutatore.piede",
    vista: "commutatore",
    prototipo: ".sw-foot",
    app: ".sw-foot",
    proprieta: ["height", "padding-left", "padding-right", "border-top-color", "color", "font-size"],
  },
];

export const ANIMAZIONI = [
  {
    id: "commutatore.esc.hover",
    stati: ["chiaro-1100", "scuro-1100"],
    prototipo: {
      prepara: async (page) => {
        await apriCommutatorePrototipo(page);
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        await page.hover(".sw-esc");
      },
      attende: ".sw-esc",
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await apriCommutatoreApp(page);
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        await page.hover(".sw-esc");
      },
      attende: ".sw-esc",
    },
    elementi: [
      {
        id: "esc",
        prototipo: ".sw-esc",
        app: ".sw-esc",
        proprieta: ["background-color", "color"],
      },
    ],
  },
];

export const DA_COPRIRE = [];
