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
      await writeInCell(page, 6, 1, "=SUM(B2:B4");
    },
  },
  {
    // Come la vista `xl-errore` del simulatore: una formula che non si legge,
    // confermata con Invio. Il simulatore resta nella cella e dice perché
    // sotto di lei (`.xl-err`); l'app di oggi fa quel che fa, e il modo in cui
    // lo dice arriva con T39. La scena non aspetta un testo che l'app non ha
    // ancora: la quiete delle foto basta.
    id: "foglio-formula-errore",
    title: "Foglio: la formula «=SUM(1,» che non si legge, confermata nella cella B7",
    query: "workbook=1&foglio=vassoio",
    prepare: async (page) => {
      await openWorkbook(page);
      await writeInCell(page, 6, 1, "=SUM(1,");
      await page.keyboard.press("Enter");
    },
  },
];
