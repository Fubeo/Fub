// La mappa di conformità dei pezzi comuni della cornice (`piano/cornice-finestra`, T4):
// pulsante della barra, pastiglia che scivola e suggerimento scuro.
// La scelta a segmenti (`.segm`) non ha ancora un posto nell'app e sta in `DA_COPRIRE`.
import { BASE } from "./confronto.mjs";
import { ALLINEAMENTO, DIMENSIONI, STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-base");
export { STATI, TRADUZIONE, TRADUZIONI };

export const VISTE = {
  /// La cornice a riposo: il pulsante della barra e la pastiglia.
  base: {
    stati: TUTTI,
    prototipo: { prepara: async () => {} },
    app: { scena: "startup" },
  },
  /// Il suggerimento scuro aperto su un pulsante della barra.
  suggerimento: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await page.locator('#topbar [data-act="inspector"]').hover();
        await page.waitForFunction(() => {
          const tip = document.querySelector("#tip");
          return tip && !tip.hidden;
        });
      },
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await page.locator("#activity-button").hover();
        await page.waitForFunction(() => {
          const tip = document.querySelector("#fub-tooltip");
          return tip && !tip.hidden;
        });
      },
    },
  },
};

export const PEZZI = [
  {
    id: "base.pulsante",
    vista: "base",
    prototipo: "#topbar .status-notice",
    app: "#activity-button",
    proprieta: [...BASE, ...DIMENSIONI, ...ALLINEAMENTO],
  },
  {
    id: "base.pulsante.hover",
    vista: "base",
    prototipo: "#topbar .status-notice",
    app: "#activity-button",
    gesto: { tipo: "hover", prototipo: "#topbar .status-notice", app: "#activity-button" },
    proprieta: ["background-color", "color", "border-radius"],
  },
  {
    id: "base.pastiglia",
    vista: "base",
    attende: "T8/T12 (montano .sel-glide nell'albero e nel binario)",
    prototipo: "#tree-glide",
    app: ".sel-glide",
    proprieta: ["background-color", "border-radius", "height"],
  },
  {
    id: "base.suggerimento",
    vista: "suggerimento",
    prototipo: "#tip",
    app: "#fub-tooltip",
    proprieta: [...BASE, "font", "box-shadow"],
  },
];

export const DA_COPRIRE = [
  {
    id: "base.segm",
    prototipo: ".segm",
    app: ".segm",
    perche: "la monta il primo compito che la usa",
  },
];
