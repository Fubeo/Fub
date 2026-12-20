// Le scene dell'area «barra» (piano `piano/cornice-office`, T27): ciò che il
// vassoio mostra in un posto preciso del documento, sulla lettera del banco.
// La sezione contestuale è del kit: la confronta `conformita/documenti/ufficio.mjs`.
// Un pezzo di `scene/shell-documenti.mjs`.
import { cursoreAllInizio, dueFotogrammi } from "./immissione.mjs";
import { LETTERA } from "./lettera.mjs";

const TABELLA = '.pane.focus .of-tab[data-sec="table"]:not([hidden])';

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
];
