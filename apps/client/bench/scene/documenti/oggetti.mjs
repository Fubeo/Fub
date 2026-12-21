// Le scene dell'area «oggetti» (piano `piano/cornice-office`, T26): un'immagine e una formula prese col
// mouse, due immagini scelte insieme e il lazo mentre gira, sulla lettera del banco; l'immagine presa con la
// sezione Oggetto del vassoio (T27, mappa `conformita/documenti/barra.mjs`). Gli oggetti sono
// dipinti nel canvas, senza un elemento: si clicca nel loro punto, in pixel dall'angolo della pagina
// (la finestra è larga 1280, la pagina 668). La mappa `conformita/documenti/oggetti.mjs` confronta la
// cornice su `documenti-oggetto` e `documenti-formula`. Un pezzo di `scene/shell-documenti.mjs`.
import { openWordDocument } from "../gesti-documenti.mjs";
import { cursoreAllInizio, dueFotogrammi } from "./immissione.mjs";
import { LETTERA } from "./lettera.mjs";

/// Il quadro «Le barche» nella prima pagina e la formula nella seconda.
const QUADRO = { x: 487, y: 294 };
const FORMULA = { x: 332, y: 330 };
/// L'immagine incollata in cima, accanto alla data.
const NUOVA = { x: 392, y: 117 };
/// Il giro del lazo attorno al quadro, ancora aperto.
const GIRO = [[392, 214], [474, 200], [584, 222], [594, 300], [560, 372], [450, 378], [396, 350], [384, 280]];

const cornice = (page, k) => page.waitForSelector(`.pane.focus .dx-frame[data-k="${k}"]`, { timeout: 10_000 });

/// Quanto è larga la pagina nella finestra di 1280 punti, per cui sono presi i punti qui sopra.
const LARGA = 668;

/// Il punto della finestra dove sta `at` della pagina numero `pagina`. In una finestra più larga
/// lo zoom cresce con la pagina, e il punto con lui.
export async function punto(page, at, pagina = 0) {
  const paper = await page.locator(".pane.focus .dx-paper").nth(pagina).boundingBox();
  if (!paper) throw new Error(`la pagina ${pagina + 1} della lettera non si vede`);
  const k = paper.width / LARGA;
  return { x: paper.x + at.x * k, y: paper.y + at.y * k };
}

/// Porta il puntatore sul punto e aspetta che il riquadro sappia che lì c'è un oggetto: il cursore cambia
/// quando il motore ha risposto (la mano che sposta, o l'indice su ciò che sta nella riga).
async function sopra(page, p) {
  await page.mouse.move(p.x - 1, p.y);
  await page.mouse.move(p.x, p.y);
  await page.waitForFunction(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el !== null && ["move", "pointer"].includes(getComputedStyle(el).cursor);
  }, p, { timeout: 10_000 });
}

/// Un'altra immagine nella prima pagina, incollata in cima alla lettera. L'incolla passa dal campo nascosto,
/// come quello di una persona; il testo scende, e il quadro con lui.
async function incollaImmagine(page) {
  await cursoreAllInizio(page);
  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 180, height: 90 });
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#c9d8ea";
    pen.fillRect(0, 0, 180, 90);
    pen.fillStyle = "#8a4b2a";
    pen.fillRect(40, 30, 100, 40);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([blob], "sala.png", { type: "image/png" }));
    document.querySelector(".pane.focus .dx-ime").dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await page.locator(".pane.focus .dx-caret").waitFor();
  const nuova = await punto(page, NUOVA);
  // Il motore ha impaginato quando nel punto dell'immagine ce n'è una.
  await sopra(page, nuova);
  return nuova;
}

export const SCENE = [
  {
    id: "documenti-oggetto",
    title: "Documenti: un'immagine presa con un clic, con la cornice e le otto maniglie",
    query: LETTERA,
    prepare: async (page) => {
      await openWordDocument(page);
      const p = await punto(page, QUADRO);
      await sopra(page, p);
      await page.mouse.click(p.x, p.y);
      await cornice(page, "img");
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-vassoio-oggetto",
    title: "Documenti: un'immagine presa e la sezione Oggetto del vassoio, col testo intorno",
    query: LETTERA,
    // A 1280 punti, coi due pannelli aperti e la linguetta «Disegna», «Elimina»
    // va in «Altri comandi»: il prototipo, coi suoi pannelli, la tiene in vista
    // e la mappa di conformità la legge. Come `documenti-intestazione`, la
    // finestra è più larga (il banco delle foto la dà prima e rimette la sua dopo).
    viewport: { width: 1680, height: 800 },
    prepare: async (page) => {
      await openWordDocument(page);
      const p = await punto(page, QUADRO);
      await sopra(page, p);
      await page.mouse.click(p.x, p.y);
      await cornice(page, "img");
      await page.locator('.pane.focus .of-tab[data-sec="obj"]:not([hidden])').click();
      await page.waitForSelector('.pane.focus .of-bar[data-sec="obj"] [data-c="ow-inline"]');
      // La mappa di conformità dà la sua finestra di 1280 punti: anche lì la
      // finestra si allarga finché «Elimina» è in vista.
      const remove = page.locator('.pane.focus .of-bar[data-sec="obj"] [data-c="o-x"]');
      if (!(await remove.isVisible())) {
        await page.setViewportSize({ width: 1680, height: page.viewportSize()?.height ?? 800 });
        await remove.waitFor({ state: "visible" });
      }
      await page.mouse.move(0, 0);
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-formula",
    title: "Documenti: una formula presa con un clic, con la cornice senza maniglie",
    query: LETTERA,
    prepare: async (page) => {
      await openWordDocument(page);
      await page.locator(".pane.focus .dx-scroll").evaluate((scroll) => {
        scroll.scrollTop = 900;
      });
      await page.waitForFunction(() => document.querySelectorAll(".pane.focus .dx-paper")[1]?.querySelector("canvas.dx-tile"));
      const p = await punto(page, FORMULA, 1);
      await sopra(page, p);
      await page.mouse.click(p.x, p.y);
      await cornice(page, "eq");
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-oggetti",
    title: "Documenti: due immagini scelte insieme, con un contorno solo",
    query: LETTERA,
    prepare: async (page) => {
      await openWordDocument(page);
      const nuova = await incollaImmagine(page);
      await page.mouse.click(nuova.x, nuova.y);
      await cornice(page, "img");
      const quadro = await punto(page, { x: QUADRO.x, y: QUADRO.y + 64 });
      await page.keyboard.down("Shift");
      await page.mouse.click(quadro.x, quadro.y);
      await page.keyboard.up("Shift");
      await page.waitForSelector(".pane.focus .dx-lsel", { timeout: 10_000 });
      await dueFotogrammi(page);
    },
  },
  {
    id: "documenti-lazo",
    title: "Documenti: il lazo che gira attorno a un'immagine, mentre si tiene Alt",
    query: LETTERA,
    prepare: (page) => openWordDocument(page),
    // Il giro si fa qui: dopo `prepare` il banco porta il puntatore in un angolo, e il lazo lo seguirebbe.
    hover: async (page) => {
      const [da, ...giro] = await Promise.all(GIRO.map(([x, y]) => punto(page, { x, y })));
      await page.mouse.move(da.x, da.y);
      await page.keyboard.down("Alt");
      await page.mouse.down();
      // Alt serve solo a cominciare: tenuto giù, il banco della tastiera direbbe Alt+Tab e Alt+Invio.
      await page.keyboard.up("Alt");
      for (const p of giro) await page.mouse.move(p.x, p.y, { steps: 4 });
      await page.waitForSelector(".pane.focus .dx-lasso", { timeout: 10_000 });
      await dueFotogrammi(page);
    },
  },
];
