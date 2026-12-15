// La mappa di conformità della testa del Design (T15 del piano
// `piano/cornice-disegno`): con una scelta le azioni rapide del simulatore
// (`svzQuick`, `.svz-qa` nel margine `#stack`) contro `.draw-design-testa-qa`
// dell'app, nel Design del margine; senza scelta il foglio coi colori usati
// (`svzDesignNone`, `.svz-sheet`) contro `.draw-design-testa-sheet`. Lo spazio
// è il Completo, quello che il banco apre; nel Semplice la testa è la stessa.
//
// Le scelte non sono le stesse dai due lati: nel simulatore Ctrl A sceglie
// tutto (più oggetti), nell'app la scena sceglie la prima forma. Si
// confrontano il blocco, la testata, il primo pulsante, le due pastiglie e
// «Tutto per questa scelta», che ci sono in tutti e due i casi.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-barra   → disegno-cornice-barra.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-barra
import { apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

/// A 760 px il simulatore chiude la colonna di destra (`#right-pane`), e il
/// Design non c'è; l'app lo porta nel cassetto dell'ispettore, che le sue
/// foto a 800 px già mostrano (`disegno-fam-colore-800`).
const LARGHI = ["chiaro-1280", "scuro-1280"];

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("barra");

/// Il Design del simulatore, nel margine; dell'app, nel pannello del Design.
const PS = "#stack";
const AS = "#surface-panel-draw-design";

async function sceltaNelPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "full", modo: "modifica" });
  await page.keyboard.press("v");
  await page.keyboard.press("Control+a");
  await page.waitForSelector(`${PS} .svz-qa`, { timeout: 5000 });
}

async function foglioNelPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "full", modo: "modifica" });
  await page.waitForSelector(`${PS} .svz-sheet`, { timeout: 5000 });
}

/// Nell'app: la scena del Design con la prima forma scelta; per il foglio, Esc
/// sulla tavola toglie la scelta.
async function foglioNellApp(page) {
  await page.focus(".pane.focus .draw-surface");
  await page.keyboard.press("Escape");
  await page.waitForSelector(`${AS} .draw-design-testa-sheet`, { timeout: 5000 });
}

export const VISTE = {
  scelta: {
    stati: LARGHI,
    prototipo: { prepara: sceltaNelPrototipo },
    app: { scena: "disegno-fam-colore", prepara: (page) => page.waitForSelector(`${AS} .draw-design-testa-qa`, { timeout: 5000 }) },
  },
  foglio: {
    stati: LARGHI,
    prototipo: { prepara: foglioNelPrototipo },
    app: { scena: "disegno-fam-colore", prepara: foglioNellApp },
  },
};

const BLOCCO = ["display", "gap", "padding"];
const TESTATA = ["display", "gap", "padding", "color", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform"];
const PULSANTE = ["display", "align-items", "gap", "height", "padding", "border-radius", "background-color", "color", "font-size", "font-weight"];
const PASTIGLIA = ["height", "padding", "border-radius", "color", "font-size", "box-shadow"];
const ALTRO = ["display", "gap", "height", "padding", "border-radius", "color", "font-size", "font-weight", "box-shadow"];
const RIGA = ["display", "align-items", "gap", "min-height", "padding", "font-size"];
const COLORE = ["display", "align-items", "gap", "height", "padding", "border-radius", "font-size"];
const COMODITA = ["display", "align-items", "gap", "height", "margin-top", "padding", "border-top-width", "border-top-color", "color", "font-size", "font-weight"];

export const PEZZI = [
  { id: "azioni.blocco", vista: "scelta", prototipo: `${PS} .svz-qa`, app: `${AS} .draw-design-testa-qa`, proprieta: BLOCCO },
  { id: "azioni.testata", vista: "scelta", prototipo: `${PS} .svz-qa .svz-qah`, app: `${AS} .draw-design-testa-qa .draw-design-testa-h`, proprieta: TESTATA },
  { id: "azioni.pulsante", vista: "scelta", prototipo: `${PS} .svz-qb`, app: `${AS} .draw-design-testa-b`, proprieta: PULSANTE },
  { id: "azioni.uguali", vista: "scelta", prototipo: `${PS} .svz-simi button`, app: `${AS} .draw-design-testa-simi button`, proprieta: PASTIGLIA },
  { id: "azioni.tutto", vista: "scelta", prototipo: `${PS} .svz-qmore`, app: `${AS} .draw-design-testa-more`, proprieta: ALTRO },
  { id: "foglio.blocco", vista: "foglio", prototipo: `${PS} .svz-sheet`, app: `${AS} .draw-design-testa-sheet`, proprieta: BLOCCO },
  { id: "foglio.misura", vista: "foglio", prototipo: `${PS} .svz-kv`, app: `${AS} .draw-design-testa-kv`, proprieta: RIGA },
  { id: "foglio.colore", vista: "foglio", prototipo: `${PS} .svz-crow`, app: `${AS} .draw-design-testa-crow`, proprieta: COLORE },
  { id: "foglio.comodita", vista: "foglio", prototipo: `${PS} .svz-sh`, app: `${AS} .draw-design-testa-sh`, proprieta: COMODITA },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
// «Tutto per», Ruota e il fumetto dei colori si aprono sopra il foglio:
// restano da coprire nella mappa dei fogli che galleggiano.
export const DA_COPRIRE = [
  { id: "tutto-per.foglio", prototipo: ".svz-all", app: ".draw-tutto-per", perche: "il foglio «Tutto per questa scelta» galleggia sopra la tavola: lo copre la mappa dei fogli (T9)" },
  { id: "ruota.finestra", prototipo: ".svz-dt", app: ".draw-ruota", perche: "la finestrella «Ruota» del Semplice: lo copre la mappa dei fogli (T9)" },
  { id: "colori.fumetto", prototipo: ".svz-cpop", app: ".draw-design-ricolora", perche: "il fumetto «Cambia … in» dei colori usati: lo copre la mappa dei fogli (T9)" },
];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
