// La mappa di conformità dell'invito sul foglio vuoto (T14 del piano
// `piano/cornice-disegno`): `.svz-empty` del simulatore contro
// `.draw-foglio-vuoto` dell'app, nei due spazi. Il foglio si svuota allo stesso
// modo dalle due parti, come la scena `z7` del prototipo: un clic sul foglio,
// Ctrl A e Canc. Il fumetto lungo aspetta T9, il primo pulsante che lo usa.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-inviti   → disegno-cornice-inviti.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-inviti  (--attese: anche i pezzi in attesa)
import { A, P, TUTTI, apriNelPrototipo, attende, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("inviti");

const VUOTO = "svg-vuoto-banco";

/// Apre nel simulatore un disegno vuoto e aspetta l'invito. La pianta non si
/// svuota da tastiera: Ctrl A sceglie solo i livelli aperti, e la pianta ne
/// ha di chiusi. Un file che il simulatore non conosce nasce dal suo `<svg>`
/// vuoto (`svgDoc`), come un disegno nuovo.
async function svuotaNelPrototipo(page, spazio) {
  await page.evaluate((id) => {
    window.__fub.N[id] ??= { t: "Vuoto.svg", view: "svg", ico: "layers", path: [], dir: "", info: "" };
  }, VUOTO);
  await apriNelPrototipo(page, { spazio, modo: "modifica", file: VUOTO });
  await page.waitForSelector(`${P} .svz-empty:not([hidden])`, { timeout: 10000 });
}

/// Nell'app: lo spazio dal menu della banda (il banco parte dal Completo),
/// poi Ctrl A e Canc sul disegno del banco, che non ha livelli chiusi. Se il motore arriva fra il clic e
/// Ctrl A e si prende i tasti, il gesto si ripete (al più tre volte).
async function svuotaNellApp(page, spazio) {
  if (spazio === "simple") {
    await page.waitForSelector('.draw-banda:not([hidden]) [data-banda="space"]');
    await page.click('.draw-banda [data-banda="space"]');
    await page.click("#context-menu [role='menuitemradio']:has-text('Semplice')");
    await page.waitForSelector("#context-menu", { state: "hidden" });
  }
  const foglio = await page.locator(`${A} .draw-surface`).first().boundingBox();
  if (!foglio) throw new Error("il foglio del disegno non c'è");
  for (let prova = 0; prova < 3; prova += 1) {
    // Al centro del foglio: in alto a sinistra, nel Semplice largo, galleggia
    // l'astuccio degli strumenti, che si prenderebbe il clic e il fuoco.
    await page.mouse.click(foglio.x + foglio.width / 2, foglio.y + foglio.height / 2);
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    const vuoto = await page
      .waitForSelector(`${A} .draw-foglio-vuoto:not([hidden])`, { timeout: 3000 })
      .then(() => true, () => false);
    if (vuoto) return;
  }
  throw new Error("l'invito del foglio vuoto non è comparso dopo Ctrl A e Canc");
}

/// Nel simulatore: il disegno nel Semplice e il puntatore su una casella
/// dell'astuccio con una famiglia, il cui fumetto ha la terza riga («Tieni
/// premuto, tasto destro o ↑: gli altri …», `svg-v27.js` 121).
async function fumettoNelPrototipo(page) {
  await apriNelPrototipo(page, { spazio: "simple", modo: "modifica" });
  const casella = page.locator(`${P} .svz-scroll [data-tip*="Tieni premuto"]`).first();
  await casella.waitFor({ state: "visible", timeout: 10000 });
  await casella.hover();
  await page.waitForSelector("#app .tip.svz-tip:not([hidden])", { timeout: 5000 });
}

export const VISTE = {
  fumetto: {
    stati: TUTTI,
    prototipo: { prepara: fumettoNelPrototipo },
    app: { scena: "draw-open" },
  },
  "vuoto-semplice": {
    stati: TUTTI,
    prototipo: { prepara: (page) => svuotaNelPrototipo(page, "simple") },
    app: { scena: "draw-open", prepara: (page) => svuotaNellApp(page, "simple") },
  },
  "vuoto-completo": {
    stati: TUTTI,
    prototipo: { prepara: (page) => svuotaNelPrototipo(page, "full") },
    app: { scena: "draw-open", prepara: (page) => svuotaNellApp(page, "full") },
  },
};

const INVITO = ["color", "font-size", "line-height", "font-family", "gap", "white-space", "text-align", "pointer-events", "z-index"];
const TITOLO = ["color", "font-weight", "font-size", "opacity"];
const TASTO = ["padding", "border-radius", "background-color", "font-size", "font-family"];

const pezzi = (vista) => [
  { id: `${vista}.invito`, vista, prototipo: `${P} .svz-empty`, app: `${A} .draw-foglio-vuoto`, proprieta: INVITO },
  { id: `${vista}.titolo`, vista, prototipo: `${P} .svz-empty b`, app: `${A} .draw-foglio-vuoto b`, proprieta: TITOLO },
  { id: `${vista}.tasto`, vista, prototipo: `${P} .svz-empty kbd`, app: `${A} .draw-foglio-vuoto kbd`, proprieta: TASTO },
];

export const PEZZI = [
  ...pezzi("vuoto-semplice"),
  ...pezzi("vuoto-completo"),
  // Il fumetto lungo: nessun pulsante dell'app lo usa prima delle caselle
  // dell'astuccio (T9), che lo aprono passandoci sopra.
  ...attende("piano/cornice-disegno T9", [
    { id: "fumetto.lungo", vista: "fumetto", prototipo: "#app .tip.svz-tip", app: ".shell-tooltip--lungo", proprieta: ["max-width", "white-space"] },
    { id: "fumetto.riga", vista: "fumetto", prototipo: "#app .tip.svz-tip .svz-tipl", app: ".shell-tooltip--lungo .shell-tooltip-lunga", proprieta: ["display", "margin-top", "font-weight", "opacity", "line-height"] },
  ]),
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
export const DA_COPRIRE = [];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
