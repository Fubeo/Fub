// La mappa di conformità e animazioni dell'albero e del cassetto
// (`piano/cornice-finestra`, T8): righe, cartella, pastiglia `.sel-glide`,
// velo della cartella (`.tree-veil`) e puntino dei file aperti (`.row-open`).
import { BASE } from "./confronto.mjs";
import { STATI, TRADUZIONE, TRADUZIONI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-albero");
export { STATI, TRADUZIONE, TRADUZIONI };

const LARGHI = ["chiaro-1100", "scuro-1100"];

export const VISTE = {
  /// L'albero aperto nel cassetto di sinistra con una nota aperta e il puntatore
  /// su una cartella aperta per accendere il velo.
  albero: {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await page.waitForSelector("#rows .tree-row");
        const dir = page.locator('#rows .tree-dir[data-open] > .tree-row').first();
        await dir.hover();
        await page.waitForSelector('#tree-veil[data-on]');
      },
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
        const openDir = page.locator('#file-list li[role="treeitem"][aria-expanded="true"] > .tree-row').first();
        if (await openDir.count()) {
          await openDir.hover();
          await page.waitForSelector('#file-list .tree-veil[data-on]');
        }
      },
    },
  },
};

export const PEZZI = [
  {
    id: "albero.riga",
    vista: "albero",
    prototipo: "#rows .tree-row:not([aria-selected=\"true\"])",
    app: '#file-list li[role="treeitem"]:not([aria-selected="true"]) > .tree-row',
    proprieta: ["height", "padding-right", "border-radius", "font-size", "color"],
  },
  {
    id: "albero.cartella-nome",
    vista: "albero",
    prototipo: "#rows .tree-row.is-dir > .row-name",
    app: "#file-list .tree-row.folder > .row-name",
    proprieta: ["font-weight"],
  },
  {
    id: "albero.pastiglia",
    vista: "albero",
    prototipo: "#tree-glide",
    app: "#file-list .sel-glide",
    proprieta: ["background-color", "border-radius"],
  },
  {
    id: "albero.velo",
    vista: "albero",
    prototipo: "#tree-veil",
    app: "#file-list .tree-veil",
    proprieta: ["background-color", "border-radius"],
  },
  {
    id: "albero.aperto-visibile",
    vista: "albero",
    prototipo: "#rows .row-open[data-vis] > i",
    app: "#file-list .row-open[data-vis] > i",
    proprieta: ["width", "height", "border-radius", "background-color"],
  },
  {
    id: "albero.freccia",
    vista: "albero",
    prototipo: "#rows .twist",
    app: "#file-list .chevron",
    proprieta: ["width", "height"],
  },
  {
    id: "albero.sezione",
    vista: "albero",
    prototipo: "#rows .sec",
    app: ".files-panel .panel-title ~ .panel-title",
    proprieta: ["color", "font-size", "letter-spacing", "text-transform"],
  },
];

export const DA_COPRIRE = [];

export const ANIMAZIONI = [
  /// Il velo della cartella si accende al passaggio del puntatore (140 ms).
  {
    id: "albero.velo",
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await page.waitForSelector('#rows .tree-dir[data-open] > .tree-row');
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.locator('#rows .tree-dir[data-open] > .tree-row').first().hover(),
      attende: "#tree-veil[data-on]",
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
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.locator('#file-list li[role="treeitem"][aria-expanded="true"] > .tree-row').first().hover(),
      attende: "#file-list .tree-veil[data-on]",
    },
    elementi: [{ id: "velo", prototipo: "#tree-veil", app: "#file-list .tree-veil", proprieta: ["opacity"] }],
  },
];

export const DA_COPRIRE_ANIMAZIONI = [];
