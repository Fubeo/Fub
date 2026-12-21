// Le scene del foglio, area «modi» (T42): la Visualizzazione, col vassoio a
// riposo e la formula smorzata. Il modo si sceglie come la persona, dalla
// figura del riquadro; la superficie porta allora `data-mode`. Un pezzo di
// `scene/shell-foglio.mjs`.
import { openWorkbook } from "../gesti-documenti.mjs";
import { chooseMode } from "../gesti-scrittura.mjs";

export const SCENE = [
  {
    id: "foglio-visualizzazione",
    title: "Foglio: la Visualizzazione, col vassoio che tace",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await chooseMode(page, "view", "Visualizzazione");
      await page.waitForSelector('.pane.focus .grid-surface[data-mode="visualizzazione"] .of-bar[data-quiet]');
    },
  },
];
