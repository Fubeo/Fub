// La mappa di conformità della barra in alto e del menu di Fub
// (`piano/cornice-finestra`, T7): la riga in alto (`#topbar`), il chip del
// vault, le frecce della cronologia, il marchio nel binario e il menu di Fub aperto.
import { STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-finestra");
export { STATI, TRADUZIONE, TRADUZIONI };

export const VISTE = {
  /// A riposo: barra in alto, chip del vault, frecce e marchio nel binario.
  cornice: {
    stati: TUTTI,
    prototipo: { prepara: async () => {} },
    app: { scena: "startup" },
  },
  /// Il menu di Fub aperto dal marchio nel binario.
  menu: {
    stati: ["chiaro-1100", "scuro-1100"],
    prototipo: {
      prepara: async (page) => {
        await page.click(".brand-mark");
        await page.waitForSelector(".context-menu");
      },
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await page.click("#brand-menu");
        await page.waitForSelector("#context-menu:not([hidden])");
      },
    },
  },
};

export const PEZZI = [
  {
    id: "finestra.barra",
    vista: "cornice",
    prototipo: "#topbar",
    app: "#topbar",
    proprieta: ["height", "display"],
  },
  {
    id: "finestra.vault",
    vista: "cornice",
    prototipo: ".vault-chip",
    app: "#vault-chip",
    proprieta: ["height", "padding-left", "padding-right", "border-radius", "gap", "color", "font-weight"],
  },
  {
    id: "finestra.frecce",
    vista: "cornice",
    prototipo: "#frame-nav",
    app: "#frame-nav",
    proprieta: ["display", "gap", "margin-left"],
  },
  {
    id: "finestra.marchio",
    vista: "cornice",
    prototipo: ".brand-mark",
    app: "#brand-menu",
    proprieta: ["width", "height", "border-radius"],
  },
  {
    id: "finestra.logo",
    vista: "cornice",
    prototipo: ".brand-mark .marcuzzo",
    app: "#brand-menu .marcuzzo",
    proprieta: ["width", "height"],
  },
  {
    id: "finestra.menu",
    vista: "menu",
    prototipo: ".context-menu",
    app: "#context-menu",
    proprieta: ["border-radius", "background-color", "font-size"],
  },
];

export const DA_COPRIRE = [];
