// Le scene del foglio, area «griglia» (T41): un intervallo scelto, con la
// cella attiva e la maniglia di riempimento. Un pezzo di
// `scene/shell-foglio.mjs`. Con `riquadri=si` il finto risponde a
// `fub.cellSide`, e il piede mostra le somme dell'intervallo.
import { openWorkbook, pickGridRange } from "../gesti-documenti.mjs";

export const SCENE = [
  {
    id: "foglio-griglia",
    title: "Foglio: l'intervallo B2:C4 scelto, la cella attiva e la maniglia",
    query: "workbook=1&foglio=vassoio&riquadri=si",
    prepare: async (page) => {
      await openWorkbook(page);
      await pickGridRange(page, [1, 1], [3, 2]);
    },
  },
  {
    id: "foglio-nota",
    title: "Foglio: il cartellino di un commento con la sua risposta",
    query: "workbook=1&foglio=vassoio&riquadri=si&nota=si",
    prepare: openWorkbook,
    // L'ultimo gesto: il cartellino vive finché il puntatore resta sulla cella.
    hover: async (page) => {
      await page.locator(".pane.focus .grid-cell[data-comment]").first().hover();
      await page.locator(".grid-comment-card").waitFor();
    },
  },
];
