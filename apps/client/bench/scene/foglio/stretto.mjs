// Le scene del foglio, area «stretto» (T44): il foglio nella finestra minima
// del banco, 800 px (lo stato `*-700` della mappa stringe la finestra da sé),
// e al telefono, dove il piede lascia solo l'ultima somma. Il telefono sta
// nella pagina `mobile` (`S_FOGLIO_TELEFONO`, montata in `scene.mjs`).
import { openWorkbook, pickGridRange } from "../gesti-documenti.mjs";
import { PHONE } from "../misure.mjs";

export const SCENE = [
  {
    id: "foglio-stretto",
    title: "Foglio: la finestra minima, 800 px, il vassoio stretto",
    query: "workbook=1&foglio=vassoio",
    viewport: { width: 800, height: 800 },
    prepare: openWorkbook,
  },
];

export const TELEFONO = [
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
