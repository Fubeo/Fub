// Le scene del foglio, area «riquadri» (T46): «Cella» e «Commenti» della
// barra destra. Un pezzo di `scene/shell-foglio.mjs`. Con `riquadri=si` il
// finto risponde alle letture dei riquadri (`fake-ipc-riquadri.ts`).
import { gridCellCenter, openWorkbook } from "../gesti-documenti.mjs";

export const SCENE = [
  {
    id: "foglio-riquadri",
    title: "Foglio: la cella B4 coi suoi legami e i commenti nella barra destra",
    query: "workbook=1&foglio=vassoio&riquadri=si",
    prepare: async (page) => {
      await openWorkbook(page);
      const at = await gridCellCenter(page, 3, 1);
      await page.mouse.click(at.x, at.y);
      await page.waitForFunction(() => /Usata da/.test(document.querySelector(".xl-side")?.textContent ?? ""));
    },
  },
];
