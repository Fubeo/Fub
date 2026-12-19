// Le scene del foglio, area «miniatura» (T45): il foglio nel commutatore dei
// file aperti, dopo un altro file. Un pezzo di `scene/shell-foglio.mjs`.
import { openWorkbook } from "../gesti-documenti.mjs";
import { openNote } from "../gesti-scrittura.mjs";

export const SCENE = [
  {
    id: "foglio-commutatore",
    title: "Foglio: la miniatura nel commutatore dei file (Ctrl+Tab)",
    query: "workbook=1&foglio=vassoio&riquadri=si",
    prepare: async (page) => {
      await openWorkbook(page);
      await openNote(page, "Guida/Sintassi di Fub.md");
      // Ctrl resta giù: lasciarlo aprirebbe il file scelto.
      await page.keyboard.down("Control");
      await page.keyboard.press("Tab");
      await page.waitForSelector(".sw-prev .xl-th td");
    },
  },
];
