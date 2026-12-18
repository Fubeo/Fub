// Le scene del foglio, area «vassoio» (T36): il vassoio del foglio sulla
// Home e con la sezione contestuale Tabella. La bandiera `foglio=vassoio` monta il
// vassoio al posto del nastro (`editors/grid/vassoio/flag.ts`).
// Un pezzo di `scene/shell-foglio.mjs`; i pezzi che guardano queste scene
// stanno in `conformita/xlsx/vassoio.mjs`.
import { gridCellCenter, openWorkbook } from "../gesti-documenti.mjs";

export const SCENE = [
  {
    id: "foglio-vassoio",
    title: "Foglio: il vassoio sulla Home, la barra della formula e il piede",
    query: "workbook=1&foglio=vassoio",
    // La cella attiva su «Affitto» (A2), senza stile: su A1, in grassetto e
    // corsivo nella cartella del banco, Grassetto e Corsivo sarebbero premuti,
    // e il simulatore apre su una cella senza stile.
    prepare: async (page) => {
      await openWorkbook(page);
      const at = await gridCellCenter(page, 1, 0);
      await page.mouse.click(at.x, at.y);
      await page.waitForSelector('.pane.focus .grid-cell.active[data-row="1"][data-column="0"]');
    },
  },
  {
    id: "foglio-vassoio-tabella",
    title: "Foglio: il vassoio con la cella in una tabella, la sezione Tabella accanto alle altre",
    // `grid=conti-tabella` fa di A1:C4 una tabella (`fake-ipc-griglia.ts`):
    // senza, la cartella del banco non ne ha e la sezione non compare.
    query: "workbook=1&foglio=vassoio&grid=conti-tabella",
    prepare: async (page) => {
      await openWorkbook(page);
      const at = await gridCellCenter(page, 2, 1);
      await page.mouse.click(at.x, at.y);
      await page.waitForSelector('.pane.focus .grid-cell.active[data-row="2"][data-column="1"]');
    },
  },
];
