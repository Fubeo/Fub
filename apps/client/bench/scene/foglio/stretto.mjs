// Le scene del foglio, area «stretto» (T44): il foglio nella finestra di
// 700 px, come lo stato `*-700` della mappa, e al telefono, dove il piede
// lascia solo l'ultima somma. Un pezzo di `scene/shell-foglio.mjs`.
import { openWorkbook, pickGridRange } from "../gesti-documenti.mjs";
import { PHONE } from "../misure.mjs";

export const SCENE = [
  {
    id: "foglio-stretto",
    title: "Foglio: la finestra di 700 px, il vassoio stretto",
    query: "workbook=1&foglio=vassoio",
    viewport: { width: 700, height: 800 },
    prepare: openWorkbook,
  },
  {
    id: "foglio-telefono",
    title: "Foglio: la finestra di un telefono, 390 px, con B2:B4 scelte",
    query: "workbook=1&foglio=vassoio",
    viewport: PHONE,
    prepare: async (page) => {
      await openWorkbook(page);
      await pickGridRange(page, [1, 1], [3, 1]);
    },
  },
];
