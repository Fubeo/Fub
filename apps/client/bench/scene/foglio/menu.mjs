// Le scene del foglio, area «menu» (T38): il menu del tasto destro su una
// cella. Un pezzo di `scene/shell-foglio.mjs`.
import { gridCellCenter, openWorkbook } from "../gesti-documenti.mjs";

export const SCENE = [
  {
    id: "foglio-menu",
    title: "Foglio: il menu del tasto destro sulla cella A3",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      const at = await gridCellCenter(page, 2, 0);
      await page.mouse.click(at.x, at.y, { button: "right" });
      await page.waitForSelector(".context-menu");
    },
  },
];
