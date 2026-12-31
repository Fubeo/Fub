// Le scene dell'area «inchiostro» (piano `piano/cornice-office`, T30): l'astuccio con un tratto sulla lettera
// del banco, due segni presi col lazo con la loro barretta, e la fine di «Riproduci», che lascia la pagina
// com'era. I segni si scrivono col mouse nel margine in alto della prima pagina. La mappa
// `conformita/documenti/inchiostro.mjs` confronta l'astuccio e il canvas vivo su `documenti-penna`.
// Un pezzo di `scene/shell-documenti.mjs`.
import { cursoreAllInizio, dueFotogrammi } from "./immissione.mjs";
import { LETTERA } from "./lettera.mjs";
import { punto } from "./oggetti.mjs";

/// Due segni nel margine in alto, in pixel dall'angolo della pagina larga 668.
const ONDA = [[250, 40], [268, 28], [286, 42], [304, 28], [322, 42], [340, 28], [358, 40]];
const TAGLIO = [[392, 44], [408, 34], [430, 26], [452, 24]];
/// Il giro del lazo attorno ai due segni.
const GIRO = [[232, 14], [350, 10], [470, 12], [472, 54], [350, 62], [234, 56], [230, 20]];

/// L'astuccio aperto con la penna in mano.
async function disegna(page) {
  await cursoreAllInizio(page);
  await page.locator('.pane.focus .of-tab[data-sec="draw"]').click();
  await page.waitForSelector('.pane.focus .dx[data-tool="pen"] .pdk.dxk');
}

/// Un gesto col mouse lungo i punti della prima pagina.
async function gesto(page, punti) {
  const [primo, ...altri] = await Promise.all(punti.map(([x, y]) => punto(page, { x, y })));
  await page.mouse.move(primo.x, primo.y);
  await page.mouse.down();
  for (const p of altri) await page.mouse.move(p.x, p.y, { steps: 6 });
  await page.mouse.up();
}

/// Un tratto con l'attrezzo in mano, finché è del documento: il canvas vivo si svuota quando la pagina è dipinta.
async function tratto(page, punti) {
  await gesto(page, punti);
  await page.waitForFunction(() => !document.querySelector(".pane.focus .dx-inkl")?.hasAttribute("data-pen"));
  await dueFotogrammi(page);
}

export const SCENE = [
  {
    id: "documenti-penna",
    title: "Documenti: l'astuccio della sezione Disegna con la penna in mano e un tratto sulla carta",
    query: LETTERA,
    prepare: async (page) => {
      await disegna(page);
      await tratto(page, ONDA);
      await page.mouse.move(0, 0);
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-lazo-inchiostro",
    title: "Documenti: due segni presi col lazo, con la loro barretta",
    query: LETTERA,
    prepare: async (page) => {
      await disegna(page);
      await tratto(page, ONDA);
      await tratto(page, TAGLIO);
      await page.keyboard.press("Shift+V");
      await gesto(page, GIRO);
      await page.waitForSelector(".pane.focus .ink-sel");
      await page.mouse.move(0, 0);
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-riproduci",
    title: "Documenti: finito «Riproduci» i segni sono dov'erano, e il comando è di nuovo a riposo",
    query: LETTERA,
    prepare: async (page) => {
      await disegna(page);
      await tratto(page, ONDA);
      await tratto(page, TAGLIO);
      // L'attesa parte prima del clic: «Riproduci» dura meno di un secondo, e su una macchina lenta chi
      // comincia a guardare dopo il clic la trova già finita.
      const parte = page.waitForSelector('.pane.focus .dx-inkl[data-pen="play"]');
      await Promise.all([parte, page.locator('.pane.focus .of-bar[data-sec="draw"] [data-c="k-play"]').click()]);
      await page.waitForFunction(() => !document.querySelector(".pane.focus .dx-inkl")?.hasAttribute("data-pen"));
      await page.waitForSelector('.pane.focus .of-bar[data-sec="draw"] [data-c="k-play"]:not([aria-pressed="true"])');
      await page.mouse.move(0, 0);
      await dueFotogrammi(page);
    },
  },
];
