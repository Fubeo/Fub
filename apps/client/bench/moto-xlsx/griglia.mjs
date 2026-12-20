// Le coreografie del moto dell'area «griglia» (la griglia). Le raccoglie
// `motion-rules-xlsx.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.
// La riga Trova scende dal bordo del vassoio sopra la griglia (molla «snap»,
// spenta col moto ridotto) e, chiusa, se ne va subito.

const FIND = ".pane.focus .grid-find-shelf .of-find input";
const CELL = '.pane.focus .grid-cell[data-row="0"][data-column="0"]';

const focused = (selector) => (page) =>
  page.evaluate((s) => document.activeElement !== null && document.activeElement === document.querySelector(s), selector);

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [
  {
    id: "foglio-riga-trova",
    title: "Foglio: la riga Trova scende sopra la griglia, e con Esc se ne va",
    sources: ["src/editors/grid/vassoio/trova.ts"],
    scene: "foglio-vassoio",
    setup: async (page) => {
      await page.locator(CELL).first().click();
      await page.waitForSelector(`${CELL}.active`);
    },
    act: (page) => page.keyboard.press("Control+f"),
    arrived: focused(FIND),
    undo: (page) => page.keyboard.press("Escape"),
    returned: (page) => page.evaluate((s) => document.querySelector(s) === null, FIND),
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [
  {
    source: "src/editors/grid/engine-zoom.ts",
    reason: "la molla dello zoom non muove elementi: a ogni passo la griglia si ridisegna a un'altra percentuale, quindi celle e intestazioni cambiano misura per forza; il percorso, l'arrivo e l'interruzione li provano engine.zoom.test.ts",
  },
];
