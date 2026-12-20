// Le scene del foglio, area «riquadri-pop»: i riquadri che il vassoio apre.
// Nascono sul foglio aperto, ognuno col gesto che lo apre. Un pezzo di
// `scene/shell-foglio.mjs`.
import { gridCellCenter, openWorkbook } from "../gesti-documenti.mjs";

const BAR = ".pane.focus .grid-surface .of-bar";

/// Sceglie una sezione del vassoio e preme una sua voce, poi aspetta il riquadro.
async function apre(page, section, id, popped) {
  if (section) {
    await page.locator(`${BAR} .of-tab[data-sec="${section}"]`).click();
    await page.waitForSelector(`${BAR}[data-sec="${section}"]`);
  }
  // A 1280 molte voci stanno in «Altri comandi»: di lì, come `comandoApp`
  // della mappa.
  const button = page.locator(`${BAR} [data-c="${id}"]:not([data-arrow])`).first();
  if (await button.isVisible()) await button.click();
  else {
    const name = await button.getAttribute("aria-label");
    await page.locator(`${BAR} [data-more]`).first().click();
    await page.locator(".context-menu").getByText(name, { exact: true }).click();
  }
  await page.waitForSelector(popped);
}

/// Un clic sulla cella, finché è quella attiva.
async function scegli(page, row, column) {
  const at = await gridCellCenter(page, row, column);
  await page.mouse.click(at.x, at.y);
  await page.waitForSelector(`.pane.focus .grid-cell.active[data-row="${row}"][data-column="${column}"]`);
}

export const SCENE = [
  {
    id: "foglio-galleria",
    title: "Foglio: la galleria degli stili di tabella, con la cella in una tabella",
    // `grid=conti-tabella` fa di A1:C4 una tabella, come C8 nel simulatore.
    query: "workbook=1&foglio=vassoio&grid=conti-tabella",
    prepare: async (page) => {
      await openWorkbook(page);
      await scegli(page, 2, 1);
      await apre(page, null, "tstyle", ".of-pop.xl-gal");
    },
  },
  {
    id: "foglio-simboli",
    title: "Foglio: i simboli di Inserisci",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await apre(page, "insert", "i-sym", ".of-pop .xl-sym");
    },
  },
  {
    id: "foglio-funzioni",
    title: "Foglio: l'elenco delle funzioni di Inserisci, per categoria",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await apre(page, "insert", "i-fn", ".of-pop.xl-fnl .of-opt");
    },
  },
  {
    id: "foglio-trova",
    title: "Foglio: la riga Trova con una ricerca, il conto e la cella trovata",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await scegli(page, 0, 0);
      await page.keyboard.press("Control+f");
      await page.waitForSelector(".pane.focus .of-find input");
      await page.keyboard.type("to");
      // «Importo», la prima dopo la cella attiva.
      await page.waitForSelector('.pane.focus .grid-cell.active[data-row="0"][data-column="1"]');
    },
  },
  {
    id: "foglio-zoom",
    title: "Foglio: il riquadro dello zoom",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await page.locator(`${BAR} [data-c="zoom"]`).first().click();
      await page.waitForSelector(".of-pop .xl-zx");
    },
  },
  {
    id: "foglio-pennello",
    title: "Foglio: il pennello di formato acceso, col formato di C3",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await scegli(page, 2, 2);
      await apre(page, null, "paint", ".pane.focus .grid-surface[data-paint]");
    },
  },
  {
    // Il finto dà un filtro su A1:F6 con la colonna B filtrata
    // (`fake-ipc-riquadri.ts`): il clic sul suo pulsante apre il riquadro,
    // come quello su B4 nella scena `xldati` del simulatore.
    id: "foglio-filtro",
    title: "Foglio: il filtro della colonna B, col riquadro aperto",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      const button = page.locator('.pane.focus .grid-cell[data-row="0"][data-column="1"] > .grid-filter-button[data-on]');
      await button.click();
      await page.waitForSelector('.of-pop.xl-filter .xl-fo:not([data-all])');
    },
  },
];
