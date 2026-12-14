// Le scene del foglio, area «piede» (T40): le linguette dei fogli e le somme
// di una selezione. Un pezzo di `scene/shell-foglio.mjs`.
import { openWorkbook, pickGridRange } from "../gesti-documenti.mjs";

export const SCENE = [
  {
    id: "foglio-piede",
    title: "Foglio: il piede con le linguette e le somme di B2:B4",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await pickGridRange(page, [1, 1], [3, 1]);
    },
  },
];
