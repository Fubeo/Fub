// Le scene del foglio, area «miniatura» (T45): il foglio nel commutatore dei
// file aperti, dopo un altro file. Un pezzo di `scene/shell-foglio.mjs`.
import { openWorkbook } from "../gesti-documenti.mjs";
import { openNote } from "../gesti-scrittura.mjs";

export const SCENE = [
  {
    id: "foglio-commutatore",
    title: "Foglio: la miniatura nel commutatore dei file",
    query: "workbook=1&foglio=vassoio&riquadri=si",
    prepare: async (page) => {
      await openWorkbook(page);
      await openNote(page, "Guida/Sintassi di Fub.md");
      // Dalla testata la tavola resta ferma, come `openSwitcher` del
      // simulatore; con Ctrl+Tab il tasto resterebbe giù per tutta la scena.
      await page.locator(".pane.focus .ph-doc .ph-fmt").click();
      await page.waitForSelector(".sw-prev .xl-th td");
    },
  },
];
