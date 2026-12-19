// Le scene del foglio, area «riquadri-pop»: i riquadri che il vassoio apre.
// Nascono sul foglio aperto; il gesto che apre ciascun riquadro lo aggiunge
// il lavoro che lo porta (le gallerie, i simboli e le funzioni T37, la riga
// Trova e lo zoom T47, il filtro T48), insieme alle sue foto. Un pezzo di
// `scene/shell-foglio.mjs`.
import { gridCellCenter, openWorkbook } from "../gesti-documenti.mjs";

const aperto = (id, title, lavoro) => ({
  id,
  title: `Foglio: ${title} (il riquadro lo apre ${lavoro})`,
  query: "workbook=1&foglio=vassoio",
  prepare: openWorkbook,
});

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

export const SCENE = [
  {
    id: "foglio-galleria",
    title: "Foglio: la galleria degli stili di tabella, con la cella in una tabella",
    // `grid=conti-tabella` fa di A1:C4 una tabella, come C8 nel simulatore.
    query: "workbook=1&foglio=vassoio&grid=conti-tabella",
    prepare: async (page) => {
      await openWorkbook(page);
      const at = await gridCellCenter(page, 2, 1);
      await page.mouse.click(at.x, at.y);
      await page.waitForSelector('.pane.focus .grid-cell.active[data-row="2"][data-column="1"]');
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
  aperto("foglio-trova", "la riga Trova con una ricerca", "T47"),
  aperto("foglio-zoom", "il riquadro dello zoom", "T47"),
  aperto("foglio-filtro", "il filtro della colonna", "T48"),
];
