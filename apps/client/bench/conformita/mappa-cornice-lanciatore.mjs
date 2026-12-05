// La mappa di conformità e animazioni del lanciatore su tutta la finestra
// (`piano/cornice-finestra`, T5): velo, scheda, campo, modi, riga, piede dei
// tasti con `data-keys="show"`, gruppo delle impostazioni, apertura e chiusura.
import { BASE } from "./confronto.mjs";
import { STATI, TRADUZIONE as TRADUZIONE_CORNICE, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = { ...prototipo("cornice-lanciatore"), radice: ".win-k", radiceAnimazioni: "#app" };
export { STATI };
/// `.win-k` eredita i token dell'editor incorporato nel simulatore (come `mappa-editor.mjs`).
export const TRADUZIONE = {
  ...TRADUZIONE_CORNICE,
  "--line-2": ["--border-strong"],
  "--faint": ["--muted"],
  "--muted": ["--muted"],
  "--ink-2": ["--text"],
  "--ink": ["--text"],
};
export const TRADUZIONI = {
  interfaccia: TRADUZIONE,
  documento: TRADUZIONE,
};

export const VISTE = {
  /// Il lanciatore aperto con `Control+o` e `data-keys="show"`: velo, scheda,
  /// campo, modi, riga e riga dei tasti in fondo.
  lanciatore: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await page.evaluate(() => {
          document.documentElement.dataset.keys = "show";
        });
        await page.keyboard.press("Control+o");
        await page.waitForSelector(".win-k .k-list .k-i");
        await page.mouse.move(0, 0);
      },
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await page.evaluate(() => {
          document.documentElement.dataset.keys = "show";
        });
        await page.keyboard.press("Control+o");
        await page.waitForSelector(".launcher-input:focus");
        await page.fill(".launcher-input", ">");
        await page.waitForSelector(".launcher-row:not([data-active])");
        await page.mouse.move(0, 0);
      },
    },
  },
  /// Il modo `,` (impostazioni) con una parola cercata: intestazione del gruppo
  /// e riga di impostazione.
  impostazioni: {
    stati: ["chiaro-1100", "scuro-1100"],
    prototipo: {
      prepara: async (page) => {
        await page.keyboard.press("Control+o");
        await page.waitForSelector(".win-k #fk-q");
        await page.fill(".win-k #fk-q", ",tasti");
        await page.waitForSelector(".win-k .k-list .k-g");
        await page.waitForSelector(".win-k .k-list .k-i");
        await page.mouse.move(0, 0);
      },
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await page.keyboard.press("Control+o");
        await page.waitForSelector(".launcher-input:focus");
        await page.fill(".launcher-input", ",");
        await page.waitForSelector(".launcher-group");
        await page.waitForSelector(".launcher-row");
        await page.mouse.move(0, 0);
      },
    },
  },
};

export const PEZZI = [
  {
    id: "lanciatore.velo-posizione",
    vista: "lanciatore",
    prototipo: ".win-k .veil",
    app: ".launcher-layer",
    proprieta: ["padding-top", "padding-right", "padding-bottom", "padding-left", "display", "justify-content", "align-items"],
  },
  {
    id: "lanciatore.velo",
    vista: "lanciatore",
    prototipo: ".win-k .veil",
    app: ".launcher-veil",
    proprieta: ["background-color"],
  },
  {
    id: "lanciatore.scheda",
    vista: "lanciatore",
    prototipo: ".win-k .k",
    app: ".launcher",
    proprieta: [...BASE, "width"],
  },
  {
    id: "lanciatore.campo",
    vista: "lanciatore",
    prototipo: ".win-k .k-in input",
    app: ".launcher-input",
    proprieta: ["padding", "border", "font", "color", "background"],
  },
  {
    id: "lanciatore.modi",
    vista: "lanciatore",
    prototipo: ".win-k .k-sc",
    app: ".launcher-modes",
    proprieta: ["padding", "border", "display"],
  },
  {
    id: "lanciatore.riga",
    vista: "lanciatore",
    prototipo: ".win-k .k-i:not(.act)",
    app: ".launcher-row:not([data-active])",
    proprieta: [...BASE, "height"],
  },
  {
    id: "lanciatore.piede",
    vista: "lanciatore",
    prototipo: ".win-k .k-foot",
    app: ".launcher-foot",
    proprieta: [...BASE, "min-height", "display", "align-items", "white-space"],
  },
  {
    id: "lanciatore.piede-tasto",
    vista: "lanciatore",
    prototipo: ".win-k .k-foot kbd",
    app: ".launcher-foot kbd",
    proprieta: [...BASE],
  },
  {
    id: "lanciatore.impostazioni-gruppo",
    vista: "impostazioni",
    prototipo: ".win-k .k-g",
    app: ".launcher-group",
    proprieta: [...BASE, "position", "top"],
  },
];

export const DA_COPRIRE = [];

export const ANIMAZIONI = [
  /// Apertura del lanciatore con Ctrl O: il velo sfuma in 120 ms `ease-out`,
  /// la scheda scende (`kin`: -6 px e scala 0,975 in 200 ms).
  {
    id: "lanciatore.apertura",
    stati: ["chiaro-1100", "scuro-1100"],
    prototipo: {
      prepara: async (page) => {
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.keyboard.press("Control+o"),
      attende: ".win-k .k",
    },
    app: {
      scena: "startup",
      gesto: (page) => page.keyboard.press("Control+o"),
      attende: ".launcher",
    },
    elementi: [
      { id: "velo", prototipo: ".win-k .veil", app: ".launcher-veil", proprieta: ["opacity"] },
      { id: "scheda", prototipo: ".win-k .k", app: ".launcher", proprieta: ["geometria", "opacity"] },
    ],
  },
];

export const DA_COPRIRE_ANIMAZIONI = [];
