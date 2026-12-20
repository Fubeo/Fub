// Le scene dei pannelli laterali dei documenti (piano `piano/cornice-office`,
// T29): la lettera del banco, che ha revisioni e commenti come quella del
// prototipo, con le schede Revisioni e Commenti nella barra destra; il filo di
// un commento aperto; la scheda Proprietà. La mappa
// `conformita/documenti/pannelli.mjs` confronta `documenti-revisioni`. Un
// pezzo di `scene/shell-documenti.mjs`.
import { openWordDocument } from "../gesti-documenti.mjs";
import { LETTERA } from "./lettera.mjs";

/// Mostra la scheda `tab` dell'ispettore e aspetta che il riquadro `box` abbia i dati del motore.
async function showSide(page, tab, box, ready) {
  const shown = page.locator(`#right-pane .box[data-box="${box}"]`);
  if (!(await shown.isVisible())) await page.click(`#right-pane .mtab[data-mtab="${tab}"]`);
  await page.waitForSelector(`#right-pane .box[data-box="${box}"] ${ready}`);
}

const revisions = async (page) => {
  await openWordDocument(page);
  await showSide(page, "x1", "rich.side.revisions", ".dx-side-top");
  await page.waitForSelector('#right-pane .box[data-box="rich.side.comments"] .dx-card[data-dx-cm]');
};

export const SCENE = [
  {
    id: "documenti-revisioni",
    title: "Documenti: le revisioni e i commenti della lettera nella barra destra",
    query: LETTERA,
    prepare: revisions,
  },
  {
    id: "documenti-commenti",
    title: "Documenti: il filo di un commento aperto dalla sua scheda, sulla bolla nel margine",
    query: LETTERA,
    prepare: async (page) => {
      await revisions(page);
      await page.click('#right-pane .box[data-box="rich.side.comments"] .dx-card[data-dx-cm] >> nth=0');
      await page.waitForSelector(".of-pop.dx-thread textarea");
    },
  },
  {
    id: "documenti-commento-nuovo",
    title: "Documenti: un commento nuovo sulle parole scelte",
    query: LETTERA,
    prepare: async (page) => {
      await openWordDocument(page);
      await page.waitForSelector(".pane.focus .dx-bub");
      await page.focus(".pane.focus .dx-ime");
      await page.keyboard.press("Control+Home");
      await page.keyboard.press("Control+ArrowDown");
      await page.keyboard.press("Control+Shift+ArrowDown");
      await page.waitForSelector(".pane.focus .dx-sels > *");
      await page.keyboard.press("Control+Alt+m");
      await page.waitForSelector(".of-pop.dx-thread textarea");
      await page.fill(".of-pop.dx-thread textarea", "Aggiungi il numero di protocollo.");
    },
  },
  {
    id: "documenti-proprieta",
    title: "Documenti: le proprietà della lettera lette dal motore",
    query: LETTERA,
    prepare: async (page) => {
      await openWordDocument(page);
      await showSide(page, "x2", "rich.side.properties", ".tree-row");
    },
  },
];
