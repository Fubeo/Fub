// La mappa di conformità dei fogli affiancati (`piano/cornice-finestra`, T6):
// la carta del riquadro (`.pane::before` a fuoco e secondario), il divisore
// (`.pane-divider`) e la barra di scorrimento sul bordo (`.pane-bar`).
import { STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-pannelli");
export { STATI, TRADUZIONE, TRADUZIONI };

export const VISTE = {
  /// Un foglio solo, a riposo: la carta e la sua ombra.
  singolo: {
    stati: TUTTI,
    prototipo: { prepara: async () => {} },
    app: { scena: "startup" },
  },
  /// Due fogli affiancati: carta a fuoco, carta secondaria e divisore.
  affiancati: {
    stati: ["chiaro-1100", "scuro-1100"],
    prototipo: {
      prepara: async (page) => {
        await page.click('.pane[data-focus] [data-act="split"]');
        await page.waitForSelector('#lay[data-n="2"] .pane-divider');
      },
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await page.keyboard.press("Control+Backslash");
        await page.waitForSelector('#panes[data-n="2"] .pane-divider');
      },
    },
  },
};

export const PEZZI = [
  {
    id: "pannelli.carta",
    vista: "singolo",
    prototipo: ".pane::before",
    app: ".pane.focus::before",
    proprieta: ["background-color", "border-radius", "box-shadow"],
  },
  {
    id: "pannelli.carta-secondaria",
    vista: "affiancati",
    prototipo: ".pane:not([data-focus])::before",
    app: ".pane:not(.focus)::before",
    proprieta: ["background-color", "border-radius", "box-shadow"],
  },
  {
    id: "pannelli.divisore",
    vista: "affiancati",
    prototipo: ".pane-split[data-dir=\"row\"] > .pane-divider",
    app: ".pane-split.row > .pane-divider",
    proprieta: ["width"],
  },
];

export const DA_COPRIRE = [
  {
    id: "pannelli.barra-scorrimento",
    prototipo: ".pane > .pane-bar",
    app: ".pane > .pane-bar",
    perche: "visibile solo su un foglio più lungo della finestra; verificata in pane-bar.test.ts",
  },
];
