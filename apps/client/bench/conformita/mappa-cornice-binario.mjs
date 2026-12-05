// La mappa di conformità e animazioni del binario (`piano/cornice-finestra`, T12):
// `#rail`, `.rail-main`, `.rail-foot`, `.rail-btn`, `.rail-btn[aria-pressed="true"]`,
// `.rail-glide`, `.rail-sep`.
import { STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-binario");
export { STATI, TRADUZIONE, TRADUZIONI };

export const VISTE = {
  binario: {
    stati: TUTTI,
    prototipo: { prepara: async () => {} },
    app: {
      scena: "startup",
      prepara: async (page) => {
        const closed = await page.evaluate(() => document.getElementById("sidebar")?.hidden === true);
        if (closed) {
          await page.click('#views-ribbon .rail-btn[aria-pressed="true"]');
          await page.waitForFunction(() => document.getElementById("sidebar")?.hidden === false);
        }
      },
    },
  },
};

export const PEZZI = [
  {
    id: "binario.colonna",
    vista: "binario",
    prototipo: ".rail",
    app: "#rail",
    proprieta: ["width", "background-color", "padding-top", "padding-bottom"],
  },
  {
    id: "binario.corpo",
    vista: "binario",
    prototipo: ".rail-main",
    app: "#views-ribbon",
    proprieta: ["gap", "margin-top"],
  },
  {
    id: "binario.piede",
    vista: "binario",
    prototipo: ".rail-foot",
    app: "#rail-foot",
    proprieta: ["gap", "padding-top"],
  },
  {
    id: "binario.bottone",
    vista: "binario",
    prototipo: '.rail-main .rail-btn[aria-pressed="false"]',
    app: '#views-ribbon .rail-btn[aria-pressed="false"]',
    proprieta: ["width", "height", "border-radius", "color"],
  },
  {
    id: "binario.bottone-acceso",
    vista: "binario",
    prototipo: '.rail-main .rail-btn[aria-pressed="true"]',
    app: '#views-ribbon .rail-btn[aria-pressed="true"]',
    proprieta: ["width", "height", "border-radius", "background-color", "color"],
  },
  {
    id: "binario.piede-bottone",
    vista: "binario",
    prototipo: ".rail-foot .rail-btn",
    app: "#rail-foot .rail-btn",
    proprieta: ["width", "height", "border-radius", "color"],
  },
  {
    id: "binario.pastiglia",
    vista: "binario",
    prototipo: ".rail-glide",
    app: "#views-ribbon .rail-glide",
    proprieta: ["width", "height", "border-radius", "background-color"],
  },
];

export const ANIMAZIONI = [
  {
    id: "binario.bottone.hover",
    stati: ["chiaro-1100", "scuro-1100"],
    prototipo: {
      prepara: async (page) => {
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        await page.hover('.rail-main .rail-btn[aria-pressed="false"]');
      },
      attende: '.rail-main .rail-btn[aria-pressed="false"]',
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        await page.hover('#views-ribbon .rail-btn[aria-pressed="false"]');
      },
      attende: '#views-ribbon .rail-btn[aria-pressed="false"]',
    },
    elementi: [
      {
        id: "bottone",
        prototipo: '.rail-main .rail-btn[aria-pressed="false"]',
        app: '#views-ribbon .rail-btn[aria-pressed="false"]',
        proprieta: ["background-color", "color"],
      },
    ],
  },
];

export const DA_COPRIRE = [];
