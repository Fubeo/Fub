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
    // Nel simulatore la linguetta scelta dice il suo nome e le altre no
    // (office.css, righe 15-20): a ogni cambio le linguette cambiano larghezza
    // di colpo, e la zona dei comandi, che le segue, scorre della differenza
    // fra i due nomi; il nome della linguetta lasciata sparisce. Succede a
    // ogni gesto, non solo all'inversione, e nel prototipo è uguale.
    prototypeJumps: [
      {
        target: /div\.of-zone(?::nth-child\(\d+\))? > div\.of-sec[^ ]*(?: > [^ ]+)?$/,
        motivo: "la zona dei comandi segue le linguette, che cambiano larghezza col nome della scelta (office.css del simulatore, righe 15-20)",
      },
      {
        target: /button\.of-tab(?::nth-child\(\d+\))? > span(?::nth-child\(\d+\))?$/,
        motivo: "il nome della linguetta lasciata sparisce di colpo, come `.of-tab > span { display: none }` del simulatore (office.css, riga 15)",
      },
    ],
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [];
