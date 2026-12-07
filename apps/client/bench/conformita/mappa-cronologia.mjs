// La mappa di conformità dell'albero della Cronologia nel margine
// (`piano/cronologia-albero`, T10): righe, testa, passaggio, binari, pallino,
// contatore parole e piega.
import { PROTOTIPO as CORNICE, STATI, TRADUZIONE, TRADUZIONI } from "./cornice/comuni.mjs";

export const PROTOTIPO = {
  ...CORNICE,
  nome: "cronologia",
  ramo: "piano/cronologia-albero",
  file: "PLAN-ui/fub-simulatore.html",
  radice: "#app",
};

export { STATI, TRADUZIONE, TRADUZIONI };

const LARGHI = ["chiaro-1100", "scuro-1100"];

async function apriCronologiaPrototipo(page) {
  await page.evaluate(() => {
    window.__fub?.drawer?.("inspector", true);
  });
  await page.waitForSelector('.box[data-box="cronologia"] .hrow[data-head]');
}

async function creaPiegaPrototipo(page) {
  await apriCronologiaPrototipo(page);
  // In `seedLive` ci sono due versioni tranquille consecutive (`v2`, `v3`):
  // aggiungendo due salvataggi in cima (`v7`, `v8` + 2 nuovi) sulla linea viva
  // si forma una serie di 3+ versioni tranquille che produce `.hrow.more`.
  await page.evaluate(() => {
    const first = document.querySelector('#blocks > .blk[data-t="p"] .bc');
    if (!first || !window.__fub?.commit) return;
    for (let i = 1; i <= 4; i++) {
      first.textContent = `${first.textContent} passo${i}`;
      window.__fub.commit();
    }
  });
  await page.waitForSelector('.box[data-box="cronologia"] .hrow.more');
}

export const VISTE = {
  /// L'albero delle versioni nel riquadro Cronologia del margine destro.
  albero: {
    stati: LARGHI,
    prototipo: { prepara: apriCronologiaPrototipo },
    app: {
      scena: "cronologia-albero",
      prepara: async (page) => {
        await page.waitForSelector('#right-pane .box[data-box="history"] .history-row[data-head]');
        await page.mouse.move(0, 0);
      },
    },
  },
  /// L'albero con una fila tranquilla piegata in una sola riga (`.hrow.more` / `.is-folded`).
  piega: {
    stati: LARGHI,
    prototipo: { prepara: creaPiegaPrototipo },
    app: {
      scena: "cronologia-albero",
      prepara: async (page) => {
        await page.waitForSelector('#right-pane .box[data-box="history"] .history-row.is-folded');
        await page.mouse.move(0, 0);
      },
    },
  },
};

export const PEZZI = [
  {
    id: "cronologia.riga",
    vista: "albero",
    prototipo: '.box[data-box="cronologia"] .hrow:not([data-head]):not(.more)',
    app: '#right-pane .box[data-box="history"] .history-row:not([data-head]):not(.is-folded)',
    proprieta: ["height", "padding-left", "padding-right", "margin-left", "border-radius", "font-size", "color", "gap"],
  },
  {
    id: "cronologia.riga-testa",
    vista: "albero",
    prototipo: '.box[data-box="cronologia"] .hrow[data-head]',
    app: '#right-pane .box[data-box="history"] .history-row[data-head]',
    proprieta: ["background-color", "color", "border-radius"],
  },
  {
    id: "cronologia.riga-hover",
    vista: "albero",
    gesto: {
      tipo: "hover",
      prototipo: '.box[data-box="cronologia"] .hrow:not([data-head]):not(.more)',
      app: '#right-pane .box[data-box="history"] .history-row:not([data-head]):not(.is-folded)',
    },
    prototipo: '.box[data-box="cronologia"] .hrow:not([data-head]):not(.more)',
    app: '#right-pane .box[data-box="history"] .history-row:not([data-head]):not(.is-folded)',
    proprieta: ["background-color", "color"],
  },
  {
    id: "cronologia.binari",
    vista: "albero",
    prototipo: '.box[data-box="cronologia"] .hrow[data-head] svg.rails',
    app: '#right-pane .box[data-box="history"] .history-row[data-head] svg.history-rails',
    proprieta: ["height"],
  },
  {
    id: "cronologia.pallino-testa",
    vista: "albero",
    prototipo: '.box[data-box="cronologia"] .hrow[data-head] .rails circle.head',
    app: '#right-pane .box[data-box="history"] .history-row[data-head] .history-rails circle.head',
    proprieta: ["fill", "stroke"],
  },
  {
    id: "cronologia.delta",
    vista: "albero",
    prototipo: '.box[data-box="cronologia"] .hrow[data-head] .delta',
    app: '#right-pane .box[data-box="history"] .history-row[data-head] .history-delta',
    proprieta: ["font-size", "gap"],
  },
  {
    id: "cronologia.delta-piu",
    vista: "albero",
    prototipo: '.box[data-box="cronologia"] .hrow .delta .p',
    app: '#right-pane .box[data-box="history"] .history-row .history-delta .p',
    proprieta: ["color"],
  },
  {
    id: "cronologia.delta-meno",
    vista: "albero",
    prototipo: '.box[data-box="cronologia"] .hrow .delta .m',
    app: '#right-pane .box[data-box="history"] .history-row .history-delta .m',
    proprieta: ["color"],
  },
  {
    id: "cronologia.piega",
    vista: "piega",
    prototipo: '.box[data-box="cronologia"] .hrow.more',
    app: '#right-pane .box[data-box="history"] .history-row.is-folded',
    proprieta: ["height", "font-size", "border-radius", "color"],
  },
];

export const DA_COPRIRE = [];
