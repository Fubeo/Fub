// Le coreografie del moto dell'area «vassoio» (il vassoio del foglio). Le raccoglie
// `motion-rules-xlsx.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.
// Il vassoio è la barra comune della cornice (`kit/office-bar/bar.ts`): il
// suo moto è il cambio di sezione, col segno che scivola sotto la linguetta
// scelta e i comandi della sezione nuova che entrano (molla «snap», spenti
// col moto ridotto). Lo guarda la scena del vassoio, che lo monta con la
// bandiera `foglio=vassoio`.

const V = ".pane.focus .grid-surface .of-bar";
const tab = (section) => `${V} .of-tab[data-sec="${section}"]`;

async function press(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`niente da premere: ${selector}`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

const chosen = (section) => (page) =>
  page.evaluate((s) => document.querySelector(s)?.getAttribute("aria-selected") === "true", tab(section));

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [
  {
    id: "vassoio-sezione",
    title: "Vassoio del foglio: il segno scivola sulla sezione scelta, i suoi comandi entrano",
    sources: ["src/kit/office-bar/bar.ts"],
    scene: "foglio-vassoio",
    act: (page) => press(page, tab("insert")),
    arrived: chosen("insert"),
    undo: (page) => press(page, tab("home")),
    returned: chosen("home"),
    track: [`${V} .of-thumb`],
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [];
