// La mappa delle animazioni della levitazione del foglio al cambio di file
// (`piano/cornice-finestra`, T14): il foglio entrante `.lev-in` sale sopra il
// precedente con la molla `snap` dopo 30 ms (`LEV.wait`); col moto ridotto
// resta una sfumatura breve (`--duration-state`).
import { STATI, TRADUZIONE, TRADUZIONI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-moto");
export { STATI, TRADUZIONE, TRADUZIONI };

const LARGHI = ["chiaro-1100", "scuro-1100"];

export const VISTE = {};
export const PEZZI = [];
export const DA_COPRIRE = [];

export const ANIMAZIONI = [
  /// Cambio di file nel riquadro a fuoco: il foglio nuovo sale con `snap`
  /// (delay 30 ms, +11 px, scala 0,974 → 1) mentre il vecchio cala.
  {
    id: "moto.levitazione",
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await page.waitForSelector('#rows .tree-row[data-nid]');
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        const current = await page.evaluate(() => {
          const sel = document.querySelector('#rows .tree-row[aria-selected="true"]');
          return sel?.getAttribute("data-nid") ?? "";
        });
        const target = page.locator(`#rows .tree-row[data-nid]:not([data-nid="${current}"])`).first();
        await target.click();
      },
      attende: ".pane[data-focus] .pane-sheet .sheet-view:not(.lev-out):not([hidden])",
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await page.waitForSelector("#file-list .tree-row");
        const closed = page.locator('#file-list li[role="treeitem"][aria-expanded="false"] > .tree-row .chevron').first();
        if (await closed.count()) {
          await closed.click();
          await page.waitForSelector('#file-list li[role="treeitem"][aria-expanded="true"]');
        }
        await page.waitForSelector('#file-list li[role="treeitem"]:not([aria-selected="true"]) > .tree-row.note');
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        const target = page.locator('#file-list li[role="treeitem"]:not([aria-selected="true"]) > .tree-row.note').first();
        const path = await target.getAttribute("data-path");
        await target.click();
        if (path) {
          await page.waitForSelector(`#file-list li[role="treeitem"][data-path="${path}"][aria-selected="true"]`);
        }
      },
      attende: ".pane.focus .pane-editor",
    },
    elementi: [
      {
        id: "foglio",
        prototipo: ".pane[data-focus] .pane-sheet .sheet-view:not(.lev-out):not([hidden])",
        app: ".pane.focus .pane-editor",
        proprieta: ["geometria", "opacity"],
      },
    ],
  },
];

export const DA_COPRIRE_ANIMAZIONI = [];
