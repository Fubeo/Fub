// La mappa di conformità della scheda del colore (T16 del piano
// `piano/cornice-disegno`): `.svz-float.svc` del simulatore contro
// `.draw-colore-foglio` dell'app, aperta da «Altri colori» della fila delle
// opzioni nel Semplice e dal campione «Riempimento e contorno» nel Completo. Nel Semplice con la Penna, chiusa e col «Colore a piacere» aperto;
// nel Completo col Rettangolo, con le schede Riempimento e Contorno, il tipo e
// il piede. L'animazione: il campione «Riempimento e contorno» che pulsa allo scambio.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-colore   → disegno-cornice-colore.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-colore
//   npm run bench:animazioni -- --prototipo=disegno-cornice-colore
import { A, P, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("colore");

const TASTO = { semplice: "p", completo: "r" };
const SPAZIO = { semplice: "simple", completo: "full" };

/// Il simulatore in modifica, lo strumento dal suo tasto, la scheda dal
/// pulsante della tavolozza della fila (`svg-v27.js` 606).
async function schedaNelPrototipo(page, spazio, piacere = false) {
  await apriNelPrototipo(page, { spazio: SPAZIO[spazio], modo: "modifica" });
  await page.keyboard.press(TASTO[spazio]);
  await page.waitForSelector(`${P} .svz-opts:not([hidden])`, { timeout: 10000 });
  // Nel Semplice da «Altri colori» della fila (`svg-v27.js` 614); nel Completo la
  // fila non lo ha e la scheda si apre dal campione «Riempimento e contorno» della
  // barra (`svg-v27.js` 195).
  if (spazio === "semplice") await page.click(`${P} .svz-opts [data-svzo="pal"]`);
  else await page.locator(`${P} [data-svz="fs"]`).first().click();
  await page.waitForSelector(".svz-float.svc", { timeout: 10000 });
  if (piacere) {
    await page.click('.svc [data-svc="free"]');
    await page.waitForSelector(".svc .svc-free", { timeout: 5000 });
  }
  await page.waitForTimeout(400);
}

/// L'app nello spazio scelto dalla banda (come la mappa della fila), lo
/// strumento dal suo tasto col fuoco sul foglio, la scheda da «Altri colori».
async function schedaNellApp(page, spazio, piacere = false) {
  await page.waitForSelector('.draw-banda:not([hidden]) [data-banda="space"]');
  await page.click('.draw-banda [data-banda="space"]');
  const nome = spazio === "semplice" ? /Semplice|Simple/ : /Completo|Full/;
  await page.locator("#context-menu [role='menuitemradio']").filter({ hasText: nome }).first().click();
  await page.waitForSelector("#context-menu", { state: "hidden" });
  await page.locator(`${A} .draw-surface`).first().focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press(TASTO[spazio]);
  await page.waitForSelector(`${A} .draw-opzioni:not([hidden])`, { timeout: 10000 });
  if (spazio === "semplice") await page.click(`${A} .draw-opzioni .draw-opzioni-more`);
  else await page.locator(`${A} button:has(> .svz-fs-f), ${A} button:has(.svz-fs-f)`).first().click();
  await page.waitForSelector(".draw-colore-foglio", { timeout: 10000 });
  if (piacere) {
    await page.click(".draw-colore-foglio .kit-color-free-toggle");
    await page.waitForSelector(".draw-colore-foglio .kit-color-free-body:not([hidden])", { timeout: 5000 });
  }
  await page.waitForTimeout(400);
}

const vista = (spazio, piacere) => ({
  stati: TUTTI,
  prototipo: { prepara: (page) => schedaNelPrototipo(page, spazio, piacere) },
  app: { scena: "draw-barra", prepara: (page) => schedaNellApp(page, spazio, piacere) },
});

export const VISTE = {
  semplice: vista("semplice", false),
  "semplice-piacere": vista("semplice", true),
  completo: vista("completo", false),
};

const S = ".svz-float.svc";
const K = ".draw-colore-foglio";
const SCHEDA = ["width", "padding", "border-radius", "background-color", "box-shadow", "display", "flex-direction", "gap"];
const TESTO = ["color", "font-size", "font-weight", "letter-spacing", "text-transform"];
const CAMPIONE = ["width", "height", "border-radius"];
const CHIP = ["width", "height", "border-radius", "box-shadow"];
const FILA = ["display", "gap", "padding", "border-radius", "background-color", "box-shadow"];
const PULSANTE = ["padding", "border-radius", "color", "font-size", "font-weight", "background-color", "box-shadow"];
const CAMPO = ["height", "padding", "border-radius", "border-top-color", "background-color", "color", "font-size"];

export const PEZZI = [
  // Il Semplice, chiusa.
  { id: "semplice.scheda", vista: "semplice", prototipo: S, app: K, proprieta: SCHEDA },
  { id: "semplice.titolo", vista: "semplice", prototipo: `${S} .svc-title b`, app: `${K} .kit-color-title b`, proprieta: TESTO },
  { id: "semplice.sottotitolo", vista: "semplice", prototipo: `${S} .svc-title span`, app: `${K} .kit-color-title span`, proprieta: TESTO },
  { id: "semplice.sezione", vista: "semplice", prototipo: `${S} .svc-st > span`, app: `${K} .kit-color-group-title`, proprieta: TESTO },
  { id: "semplice.campioni", vista: "semplice", prototipo: `${S} .svc-sws`, app: `${K} .kit-color-swatches`, proprieta: ["display", "flex-wrap", "gap"] },
  { id: "semplice.campione", vista: "semplice", prototipo: `${S} .svc-sw`, app: `${K} .kit-color-swatch`, proprieta: CAMPIONE },
  { id: "semplice.chip", vista: "semplice", prototipo: `${S} .svc-sw .svc-chip`, app: `${K} .kit-color-swatch .kit-color-chip`, proprieta: CHIP },
  { id: "semplice.piacere", vista: "semplice", prototipo: `${S} .svc-free-t`, app: `${K} .kit-color-free-toggle`, proprieta: ["display", "gap", "padding", "color", "font-size", "font-weight"] },
  { id: "semplice.arcobaleno", vista: "semplice", prototipo: `${S} .svc-rb`, app: `${K} .kit-color-rb`, proprieta: ["width", "height", "border-radius"] },
  // Il «Colore a piacere» aperto.
  { id: "piacere.area", vista: "semplice-piacere", prototipo: `${S} .svc-area`, app: `${K} .kit-color-area`, proprieta: ["height", "border-radius", "box-shadow"] },
  { id: "piacere.tinta", vista: "semplice-piacere", prototipo: `${S} .svc-hue`, app: `${K} .kit-color-hue`, proprieta: ["height", "border-radius"] },
  { id: "piacere.codice", vista: "semplice-piacere", prototipo: `${S} .svc-in input`, app: `${K} .kit-color-input`, proprieta: CAMPO },
  { id: "piacere.formato", vista: "semplice-piacere", prototipo: `${S} .svc-code select`, app: `${K} .kit-color-format`, proprieta: CAMPO },
  { id: "piacere.contagocce", vista: "semplice-piacere", prototipo: `${S} .svc-code [data-svc="drop"]`, app: `${K} .kit-color-dropper`, proprieta: ["width", "height", "border-radius", "background-color"] },
  { id: "piacere.opacita", vista: "semplice-piacere", prototipo: `${S} .svc-num`, app: `${K} .kit-color-opacity-box`, proprieta: ["height", "padding", "border-radius", "border-top-color", "background-color"] },
  { id: "piacere.anteprima", vista: "semplice-piacere", prototipo: `${S} .svc-prev`, app: `${K} .kit-color-opacity-prev`, proprieta: ["width", "height", "border-radius"] },
  // Il Completo.
  { id: "completo.schede", vista: "completo", prototipo: `${S} .svc-tabs`, app: `${K} .kit-color-tabs`, proprieta: FILA },
  { id: "completo.scheda-scelta", vista: "completo", prototipo: `${S} .svc-tab[aria-pressed="true"]`, app: `${K} .kit-color-tab[aria-pressed="true"]`, proprieta: PULSANTE },
  { id: "completo.scheda", vista: "completo", prototipo: `${S} .svc-tab[aria-pressed="false"]`, app: `${K} .kit-color-tab[aria-pressed="false"]`, proprieta: PULSANTE },
  { id: "completo.scambia", vista: "completo", prototipo: `${S} .svc-tabs [data-svc="swap"]`, app: `${K} .kit-color-swap`, proprieta: ["width", "border-radius", "color"] },
  { id: "completo.tipo", vista: "completo", prototipo: `${S} .svc-type`, app: `${K} .kit-color-seg`, proprieta: FILA },
  { id: "completo.tipo-scelto", vista: "completo", prototipo: `${S} .svc-type > [aria-pressed="true"]`, app: `${K} .kit-color-seg > [aria-pressed="true"]`, proprieta: PULSANTE },
  { id: "completo.piede", vista: "completo", prototipo: `${S} .svc-foot`, app: `${K} .kit-color-foot`, proprieta: ["display", "gap", "padding-top", "border-top-color"] },
  { id: "completo.collegamento", vista: "completo", prototipo: `${S} .svc-foot .svc-link`, app: `${K} .kit-color-foot .kit-color-link`, proprieta: ["color", "font-size", "font-weight"] },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
export const DA_COPRIRE = [];

/// Il campione «Riempimento e contorno» della barra che pulsa quando si
/// scambiano (`svcFsPulse`, svg-v28.js 133–141): i due quadrati tornano al loro
/// posto da 7 px con la molla `snap`. La pastiglia che scorre fra le schede
/// (`svcGlideFrom`) non si misura qui: il banco vuole l'elemento visibile alla fine
/// del moto e la pastiglia, finito, si toglie (nel prototipo come nell'app); la
/// provano i test della scheda.
export const ANIMAZIONI = [
  {
    id: "completo.scambia",
    stati: ["chiaro-1280", "scuro-1280"],
    prototipo: {
      prepara: (page) => schedaNelPrototipo(page, "completo"),
      gesto: (page) => page.click(`${S} [data-svc="swap"]`),
      attende: `${P} .svz-fs .svz-fs-f`,
    },
    app: {
      scena: "draw-barra",
      prepara: (page) => schedaNellApp(page, "completo"),
      gesto: (page) => page.click(`${K} .kit-color-swap`),
      attende: `${A} .svz-fs-f`,
    },
    elementi: [
      { id: "riempimento", prototipo: `${P} .svz-fs .svz-fs-f`, app: `${A} .svz-fs-f`, proprieta: ["geometria"] },
      { id: "contorno", prototipo: `${P} .svz-fs .svz-fs-s`, app: `${A} .svz-fs-s`, proprieta: ["geometria"] },
    ],
  },
];
export const DA_COPRIRE_ANIMAZIONI = [];
