// Le scene del foglio, area «griglia» (T41): un intervallo scelto, con la
// cella attiva e la maniglia di riempimento. Un pezzo di
// `scene/shell-foglio.mjs`.
import { openWorkbook, pickGridRange } from "../gesti-documenti.mjs";

export const SCENE = [
  {
    id: "foglio-griglia",
    title: "Foglio: l'intervallo B2:C4 scelto, la cella attiva e la maniglia",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await pickGridRange(page, [1, 1], [3, 2]);
    },
  },
];
