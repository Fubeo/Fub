// Le coreografie del moto dell'area «pop» (i riquadri del foglio). Le raccoglie
// `motion-rules-xlsx.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.
// I riquadri del vassoio sono quelli della barra comune della cornice
// (`kit/office-bar/popover.ts`): entrano dalla voce che li apre ed escono come
// immagine che sfuma, spenti col moto ridotto. Lo guarda la scena del vassoio.

const V = ".pane.focus .grid-surface .of-bar";
const COND = `${V} [data-c="cond"]:not([data-arrow])`;

async function press(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`niente da premere: ${selector}`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

const has = (selector) => (page) => page.evaluate((s) => document.querySelector(s) !== null, selector);
const lacks = (selector) => async (page) => !(await has(selector)(page));

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [
  {
    id: "vassoio-riquadro",
    title: "Vassoio del foglio: il riquadro della formattazione condizionale entra dalla voce ed esce come immagine",
    sources: ["src/kit/office-bar/popover.ts"],
    scene: "foglio-vassoio",
    act: (page) => press(page, COND),
    started: has(".of-pop"),
    arrived: has(".of-pop.xl-gal .xl-gi:focus, .of-pop.xl-gal:focus-within"),
    undo: (page) => page.keyboard.press("Escape"),
    returned: lacks(".of-pop"),
    exit: true,
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [];
