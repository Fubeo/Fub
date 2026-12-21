// Le scene dell'area «barra» (piano `piano/cornice-office`, T27): ciò che il
// vassoio mostra in un posto preciso del documento, sulla lettera del banco.
// La sezione contestuale è del kit: la confronta `conformita/documenti/ufficio.mjs`.
// Un pezzo di `scene/shell-documenti.mjs`.
import { cursoreAllInizio, dueFotogrammi } from "./immissione.mjs";
import { LETTERA } from "./lettera.mjs";

const TABELLA = '.pane.focus .of-tab[data-sec="table"]:not([hidden])';

/// Sceglie col mouse un pezzo della prima riga, dal cursore in poi: la
/// mini-barra nasce solo quando il puntatore lascia la scelta.
export async function trascinaLaScelta(page) {
  const caret = await page.locator(".pane.focus .dx-caret").boundingBox();
  if (!caret) throw new Error("il cursore all'inizio della lettera non si vede");
  const y = caret.y + caret.height / 2;
  await page.mouse.move(caret.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(caret.x + 120, y, { steps: 6 });
  await page.waitForSelector(".pane.focus .dx-sels > .dx-r");
  await page.mouse.up();
}

/// Apre la sezione Inserisci e preme la voce `id`, allargando la finestra se non ci sta.
async function inserisci(page, id) {
  await page.waitForSelector(".pane.focus .dx-caret", { state: "attached" });
  await page.locator('.pane.focus .of-tab[data-sec="insert"]').click();
  const voce = page.locator(`.pane.focus .of-bar[data-sec="insert"] [data-c="${id}"]`);
  await voce.waitFor({ state: "attached" });
  if (!(await voce.isVisible())) {
    await page.setViewportSize({ width: 1680, height: page.viewportSize()?.height ?? 800 });
    await voce.waitFor({ state: "visible" });
  }
  await voce.click();
}

export const SCENE = [
  {
    id: "documenti-tabella",
    title: "Documenti: il cursore in una cella e la sezione Tabella del vassoio",
    query: LETTERA,
    prepare: async (page) => {
      await cursoreAllInizio(page);
      // Un paragrafo alla volta, finché il cursore entra nella tabella della lettera.
      for (let i = 0; i < 40 && (await page.locator(TABELLA).count()) === 0; i++) {
        await page.keyboard.press("Control+ArrowDown");
        await page.waitForTimeout(60);
      }
      await page.locator(TABELLA).click();
      await page.waitForSelector('.pane.focus .of-bar[data-sec="table"] [data-c="tr-a"]');
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-trova",
    title: "Documenti: la riga Trova e sostituisci coi risultati segnati sulla carta",
    query: LETTERA,
    prepare: async (page) => {
      await cursoreAllInizio(page);
      await page.keyboard.press("Control+h");
      await page.locator(".pane.focus .of-find .of-fi").first().fill("marzo");
      await page.waitForSelector(".pane.focus .dx-hits > .dx-r[data-cur]");
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-intestazione",
    title: "Documenti: il modulo dell'intestazione nella sezione Layout del vassoio",
    query: LETTERA,
    // Il banco delle foto e quello dell'accessibilità danno questa finestra
    // prima e rimettono la loro dopo: allargarla solo in `prepare` la
    // lascerebbe alle scene seguenti della stessa pagina.
    viewport: { width: 1680, height: 800 },
    prepare: async (page) => {
      await cursoreAllInizio(page);
      await page.locator('.pane.focus .of-tab[data-sec="layout"]').click();
      const head = page.locator('.pane.focus .of-bar[data-sec="layout"] [data-c="head"]');
      // A 1280 punti, coi due pannelli aperti, Intestazione, Piè di pagina e
      // Numero di pagina stanno in «Altri comandi»; il modulo nasce sotto il
      // suo pulsante: la finestra si allarga finché c'è (anche per la mappa).
      if (!(await head.isVisible())) {
        await page.setViewportSize({ width: 1680, height: page.viewportSize()?.height ?? 800 });
        await head.waitFor({ state: "visible" });
      }
      await head.click();
      await page.waitForSelector(".of-pop.of-form .tog");
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-griglia",
    title: "Documenti: la griglia da cui si mette una tabella, nella sezione Inserisci",
    query: LETTERA,
    prepare: async (page) => {
      await cursoreAllInizio(page);
      await inserisci(page, "table");
      await page.waitForSelector(".of-pop.of-tg");
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-link",
    title: "Documenti: il modulo del link sul testo scelto, nella sezione Inserisci",
    query: LETTERA,
    // Come `documenti-intestazione`: a 1280 la voce sta in «Altri comandi».
    viewport: { width: 1680, height: 800 },
    prepare: async (page) => {
      await cursoreAllInizio(page);
      await trascinaLaScelta(page);
      await inserisci(page, "link");
      await page.waitForSelector(".of-pop.of-form .of-in");
      await page.mouse.move(0, 0);
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-mini-barra",
    title: "Documenti: la mini-barra sul testo scelto col mouse",
    query: LETTERA,
    prepare: async (page) => {
      await cursoreAllInizio(page);
      await trascinaLaScelta(page);
      await page.waitForSelector(".pane.focus .of-mini");
      await page.mouse.move(0, 0);
      await dueFotogrammi(page);
    },
  },
];
