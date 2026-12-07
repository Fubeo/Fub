// La shell: la Cronologia ad albero e l'anteprima della versione nella pagina
// (`piano/cronologia-albero`, T10). Un pezzo di `bench/scene.mjs`.
import { NOTE_NARROW } from "./misure.mjs";

/// Apre l'ispettore destro (se chiuso) e porta in vista il riquadro Cronologia.
async function openHistoryBox(page) {
  if (await page.isVisible('#toggle-inspector[aria-pressed="false"]')) {
    await page.click("#toggle-inspector");
    await page.waitForSelector('#toggle-inspector[aria-pressed="true"]');
  }
  const box = page.locator('#right-pane .box[data-box="history"]');
  if (!(await box.isVisible())) {
    const tab = page.locator('#right-pane .mtab[data-mtab="n1"]');
    if (await tab.isVisible()) await tab.click();
    await box.waitFor({ state: "visible" });
  }
  return box;
}

/// Clicca una versione passata (non testa, non piegata) e attende la banda e la pagina.
async function openVersionPreview(page) {
  await openHistoryBox(page);
  const row = page
    .locator('#right-pane .box[data-box="history"] .history-row[data-hv]:not([data-head])')
    .nth(1);
  await row.waitFor({ state: "visible" });
  await row.click();
  await page.waitForSelector(".pane.focus.is-version-preview .preview-banner");
  await page.waitForSelector(".pane.focus.is-version-preview .version-preview-page");
}

export const S_CRONOLOGIA = [
  {
    id: "cronologia-albero",
    title: "Cronologia: l'albero a corsie nel margine, con rami, piega e fuoco su una riga",
    prepare: async (page) => {
      await openHistoryBox(page);
      const target = page
        .locator('#right-pane .box[data-box="history"] .history-row[data-hv]:not([data-head])')
        .first();
      await target.waitFor({ state: "visible" });
      await target.focus();
      await page.keyboard.press("Shift");
    },
  },
  {
    id: "cronologia-anteprima",
    title: "Cronologia: anteprima di una versione nella pagina con la banda superiore",
    prepare: async (page) => {
      await openVersionPreview(page);
    },
  },
  {
    id: "cronologia-confronto",
    title: "Cronologia: confronto a blocchi con la versione attuale nella pagina",
    prepare: async (page) => {
      await openVersionPreview(page);
      if (await page.isVisible("#inspector-scrim")) {
        await page.click("#toggle-inspector");
        await page.waitForSelector("#inspector-scrim", { state: "hidden" });
      }
      await page.click('.pane.focus .preview-banner-btn[data-action="toggle"]');
      await page.waitForSelector('.pane.focus .preview-banner-btn[data-action="toggle"][aria-pressed="true"]');
      await page.waitForSelector(".pane.focus .version-preview-page :is(.dif-add, .dif-chg, .dif-del)");
    },
  },
  {
    id: "cronologia-stretta",
    title: "Cronologia: anteprima in un foglio stretto, dove la banda si accorcia",
    viewport: NOTE_NARROW,
    prepare: async (page) => {
      // Due fogli affiancati portano il riquadro a fuoco sotto i 560 px
      // (`@container pane (max-width: 560px)`), accorciando la banda.
      await page.keyboard.press("Control+Backslash");
      await page.waitForSelector('#panes[data-n="2"] .pane-divider');
      await openVersionPreview(page);
      if (await page.isVisible("#inspector-scrim")) {
        await page.click("#toggle-inspector");
        await page.waitForSelector("#inspector-scrim", { state: "hidden" });
      }
    },
  },
  {
    id: "cronologia-vuota",
    title: "Cronologia: nota senza versioni nel riquadro del margine",
    query: "cronologia=vuota",
    prepare: async (page) => {
      const box = await openHistoryBox(page);
      await box.locator(".ui-empty-state").waitFor({ state: "visible" });
    },
  },
  {
    id: "cronologia-binario",
    title: "Cronologia: versione di un file non di testo che non si può mostrare qui",
    query: "cronologia=binario",
    prepare: async (page) => {
      await openVersionPreview(page);
      await page.waitForSelector(".pane.focus .version-preview-cannot-show");
    },
  },
];
