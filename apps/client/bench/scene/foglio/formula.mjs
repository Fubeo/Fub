// Le scene del foglio, area «formula» (T39): una formula a metà con un
// intervallo (la cella in scrittura, i riferimenti a colori, la firma della
// funzione) e una formula che non si legge. Un pezzo di
// `scene/shell-foglio.mjs`.
import { openWorkbook, writeInCell } from "../gesti-documenti.mjs";

export const SCENE = [
  {
    id: "foglio-formula",
    title: "Foglio: la formula «=SUM(B2:B4» a metà nella cella B7",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      // La parentesi si chiude da sola: il campo mostra `=SUM(B2:B4)` col
      // cursore prima della chiusa, la formula ancora da finire.
      await writeInCell(page, 6, 1, "=SUM(B2:B4", "=SUM(B2:B4)");
      await page.waitForSelector(".xl-hint .xl-sig");
    },
  },
  {
    // Come la vista `xl-completa` del simulatore: l'elenco delle funzioni che
    // cominciano con quel che si è scritto.
    id: "foglio-formula-completa",
    title: "Foglio: «=SU» nella cella B7, con l'elenco delle funzioni che cominciano così",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await writeInCell(page, 6, 1, "=SU");
      await page.waitForSelector(".xl-ac .xl-aco[aria-selected]");
    },
  },
  {
    // Come la vista `xl-errore` del simulatore: una formula che non si legge,
    // confermata con Invio, resta aperta e dice perché. Nell'app la parentesi
    // si chiude da sola (`=SUM(1,)`, che si legge): la formula monca è `=1+`.
    id: "foglio-formula-errore",
    title: "Foglio: la formula «=1+» che non si legge, confermata nella cella B7",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await writeInCell(page, 6, 1, "=1+");
      await page.keyboard.press("Enter");
      await page.waitForSelector(".xl-hint .xl-err");
    },
  },
];
