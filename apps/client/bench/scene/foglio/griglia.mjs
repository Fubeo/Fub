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
];
