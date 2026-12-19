// Le coreografie del moto dell'area «piede» (il piede del foglio). Le raccoglie
// `motion-rules-xlsx.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.

/// Una linguetta del piede, per l'id del foglio (`data-sheet-id`, `editors/grid/piede.ts`).
const tab = (sheet) => `.grid-sheets .xl-st[data-sheet-id="${sheet}"]`;

/// Il puntatore va al centro della linguetta e preme, senza le attese di
/// `page.click`: come i gesti di `motion-choreographies.mjs`.
async function press(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`non si vede: ${selector}`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

const chosen = (sheet) => (page) =>
  page.evaluate((s) => document.querySelector(s)?.getAttribute("aria-selected") === "true", tab(sheet));

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [
  // L'ombra della linguetta scelta scivola con la molla `snap`, come
  // `x.tabSlide(…, 'snap')` del prototipo; la linguetta di un foglio appena
  // inserito entra con `soft` dallo stesso file.
  {
    id: "piede-cambio-foglio",
    title: "Piede del foglio: l'ombra scivola sulla linguetta del foglio scelto",
    sources: ["src/editors/grid/piede.ts"],
    scene: "foglio-piede",
    act: (page) => press(page, tab("s2")),
    arrived: chosen("s2"),
    undo: (page) => press(page, tab("s1")),
    returned: chosen("s1"),
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [];
