// La scena dell'area «correttore» (piano `piano/cornice-office`, T31): una
// parola sbagliata scritta in cima alla lettera, con la sua ondina e il menu
// dei suggerimenti aperto col tasto destro. La rotta del correttore è finta
// (`?correttore=refusi` in `fake-ipc-impostazioni.ts`: sbaglia `bancho`). Un
// pezzo di `scene/shell-documenti.mjs`.
import { cursoreAllInizio, dueFotogrammi } from "./immissione.mjs";
import { LETTERA } from "./lettera.mjs";

export const SCENE = [
  {
    id: "documenti-correttore",
    title: "Documenti: una parola sbagliata sottolineata, col menu dei suggerimenti aperto",
    query: `${LETTERA}&correttore=refusi`,
    prepare: async (page) => {
      await cursoreAllInizio(page);
      await page.keyboard.type("Al bancho e dal bancho di Verona.");
      await page.keyboard.press("Enter");
      // Il menu si apre sulla seconda: la prima resta scoperta, con la sua ondina.
      const mark = page.locator(".pane.focus .dx-proof").nth(1);
      await mark.waitFor({ timeout: 10_000 });
      await dueFotogrammi(page);
      // Il segno non prende il puntatore: il clic va nel suo punto, come quello di una persona.
      const box = await mark.boundingBox();
      if (!box) throw new Error("l'ondina non si vede");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
      await page.waitForSelector("#context-menu:not([hidden]) .menu-items");
      await dueFotogrammi(page);
    },
  },
];
