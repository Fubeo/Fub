// Le scene del foglio, area «formula» (T39): una formula a metà con un
// intervallo (la cella in scrittura, i riferimenti a colori, la firma della
// funzione) e una formula che dà un errore. Un pezzo di
// `scene/shell-foglio.mjs`.
import { openWorkbook, writeInCell } from "../gesti-documenti.mjs";

export const SCENE = [
  {
    id: "foglio-formula",
    title: "Foglio: la formula «=SUM(B2:B4» a metà nella cella B7",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await writeInCell(page, 6, 1, "=SUM(B2:B4");
    },
  },
  {
    id: "foglio-formula-errore",
    title: "Foglio: la formula «=1/0» confermata nella cella B7, col suo errore",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await writeInCell(page, 6, 1, "=1/0");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => /#DIV\/0!/.test(document.querySelector('.pane.focus .grid-cell[data-row="6"][data-column="1"]')?.textContent ?? ""));
    },
  },
];
