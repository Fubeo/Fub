// La mappa di conformità e delle animazioni del margine (`piano/cornice-margine`,
// T15): le schede, i riquadri, la guida dell'altezza, il selettore di figure e
// il riquadro che si ha in mano.
//
// Il prototipo è lo stesso delle altre mappe della cornice; il margine non
// cambia con la larghezza della finestra, e si guarda a 1280 nelle due luci.
//
// Il **contenuto** dei riquadri è delle loro view, non del margine: nel
// prototipo è finto (`boxBody`), e qui si confrontano solo la carta, la testata
// e la forma delle righe che `skin/margine.css` disegna. Il Calendario resta
// fuori del tutto: ha la sua mappa (`mappa-cornice-calendario.mjs`).
import { TRADUZIONE, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-margine");
export { TRADUZIONE };
export const TRADUZIONI = { interfaccia: TRADUZIONE };

export const STATI = {
  "chiaro-1280": { luce: "light", prototipo: { luce: "light", larghezza: "piena" }, finestra: { width: 1280, height: 800 } },
  "scuro-1280": { luce: "dark", prototipo: { luce: "dark", larghezza: "piena" }, finestra: { width: 1280, height: 800 } },
};
const TUTTI = Object.keys(STATI);

// ── i gesti, uguali dai due lati ───────────────────────────────────────────

/// I nomi dello stesso riquadro e della stessa scheda nei due lati.
const PROTO = { struttura: '#stack > .box[data-box="struttura"]', cronologia: '#stack > .box[data-box="cronologia"]', nota: "0", legami: "1" };
const APP = { struttura: '#right-pane .box[data-box="outline"]', cronologia: '#right-pane .box[data-box="history"]', nota: "n1", legami: "n2" };

async function pronto(page) {
  await page.waitForSelector("#mtabs .mtab[data-mtab]");
  await page.waitForSelector(".mstack > .box:not([hidden]) .box-b > *");
  await page.mouse.move(0, 0);
}
/// Il clic va dal DOM: nel prototipo un avviso può coprire la fila.
const premi = (page, selettore) => page.locator(selettore).first().evaluate((el) => el.click());
const scegli = (page, id) => premi(page, `#mtabs .mtab[data-mtab="${id}"]`);

async function modifica(page) {
  await premi(page, '#mtabs .mgroup[data-g="ctx"] .mtab[aria-selected="true"]');
  await page.waitForSelector("#mtabs .mtab.editing .mtab-in");
}
async function figure(page) {
  await modifica(page);
  await premi(page, "#mtabs .mtab-ico");
  await page.waitForSelector(".context-menu.icon-pick");
}
/// Prende il bordo in basso e lo muove finché una guida non si accende. La
/// guida è alta 0, e per Playwright «visibile» non lo sarebbe mai.
async function guida(page, riquadro) {
  const r = await page.locator(`${riquadro} > .box-size`).boundingBox();
  const x = r.x + r.width / 2;
  const y = r.y + r.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let dy = 1; dy <= 200; dy += 1) {
    await page.mouse.move(x, y + dy);
    if (await page.evaluate(() => !document.querySelector("#mguide").hidden)) return;
  }
  throw new Error("nessuna guida in 200 px di corsa");
}
/// Prende il riquadro dalla testata e lo tiene poco più in là; con `scheda`,
/// sopra quella scheda.
async function solleva(page, riquadro, scheda) {
  const r = await page.locator(`${riquadro} > .box-h`).boundingBox();
  await page.mouse.move(r.x + 90, r.y + 14);
  await page.mouse.down();
  await page.mouse.move(r.x + 92, r.y + 24, { steps: 4 });
  await page.waitForSelector(".fub-lift.up");
  if (scheda) {
    const s = await page.locator(`#mtabs .mtab[data-mtab="${scheda}"]`).boundingBox();
    await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2, { steps: 6 });
    await page.waitForSelector(".fub-lift-tags .to");
  }
}

async function senzaFile(page) {
  await page.evaluate(() => {
    const { BUF, closeBuf } = window.__fub;
    for (const id of [...BUF]) closeBuf(id);
  });
  await page.waitForSelector("#stack-empty:not([hidden])");
}

export const VISTE = {
  /// La scheda «Nota»: Struttura quanto il contenuto, Cronologia a filo.
  nota: {
    stati: TUTTI,
    prototipo: { prepara: pronto },
    app: { scena: "margine-nota", prepara: pronto },
  },
  /// La scheda «Legami»: le righe a due piani coi loro titoli.
  legami: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await pronto(page);
        await scegli(page, PROTO.legami);
        await page.waitForSelector('.box[data-box="legami"] .tree-row.two');
      },
    },
    app: {
      scena: "margine-nota",
      prepara: async (page) => {
        await scegli(page, APP.legami);
        await page.waitForSelector('.box[data-box="backlinks"] .ui-list-item');
      },
    },
  },
  /// Una scheda del Vault: mostra solo la figura, anche scelta.
  vault: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await pronto(page);
        await premi(page, '#mtabs .mgroup[data-g="vault"] .mtab[data-mtab]');
        await page.waitForSelector('.box[data-box="compiti"] .tree-row');
      },
    },
    app: { scena: "margine-vault" },
  },
  /// Un riquadro più basso del suo contenuto: sfuma verso il bordo.
  basso: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await pronto(page);
        await page.focus(`${PROTO.struttura} > .box-size`);
        await page.keyboard.press("Home");
        await page.waitForSelector(`${PROTO.struttura}[data-down]`);
      },
    },
    app: {
      scena: "margine-nota",
      prepara: async (page) => {
        await page.focus(`${APP.struttura} > .box-size`);
        await page.keyboard.press("Home");
        await page.waitForSelector(`${APP.struttura}[data-down]`);
      },
    },
  },
  vuoto: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await pronto(page);
        await senzaFile(page);
      },
    },
    app: { scena: "margine-vuoto" },
  },
  modifica: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await pronto(page);
        await figure(page);
      },
    },
    app: { scena: "margine-nota", prepara: figure },
  },
  disegno: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await pronto(page);
        await page.evaluate(() => window.__fub.show("svg-pianta"));
        await page.waitForSelector('.box[data-box="svg-livelli"] .box-b > *');
      },
    },
    app: { scena: "margine-disegno" },
  },
  guida: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await pronto(page);
        await guida(page, PROTO.struttura);
      },
    },
    app: { scena: "margine-nota", prepara: (page) => guida(page, APP.struttura) },
  },
  /// Un riquadro in mano, ancora sopra il suo posto.
  mano: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await pronto(page);
        await solleva(page, PROTO.struttura);
      },
    },
    app: { scena: "margine-nota", prepara: (page) => solleva(page, APP.struttura) },
  },
  /// Un riquadro in mano sopra un'altra scheda, che dice dove va.
  "mano-scheda": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await pronto(page);
        await solleva(page, PROTO.struttura, PROTO.legami);
      },
    },
    app: { scena: "margine-nota", prepara: (page) => solleva(page, APP.struttura, APP.legami) },
  },
};

// ── i pezzi ────────────────────────────────────────────────────────────────

const FILA = ["display", "align-items", "justify-content"];
const CARTA = ["border-radius", "background-color", "box-shadow"];
const TESTO = ["color", "font"];
const uguale = (id, vista, selettore, proprieta, altro = {}) => ({ id, vista, prototipo: selettore, app: selettore, proprieta, ...altro });

const SCELTA = '#mtabs .mgroup[data-g="ctx"] .mtab[aria-selected="true"]';
const ALTRA = '#mtabs .mgroup[data-g="ctx"] .mtab[aria-selected="false"]:not(.mmore)';

export const PEZZI = [
  // la testata e le schede
  uguale("margine.testata", "nota", ".insp-head", ["height", "padding", "gap", ...FILA]),
  uguale("margine.schede", "nota", "#mtabs", ["height", "padding", "gap", "background-color", ...FILA]),
  uguale("margine.gruppo.file", "nota", '#mtabs .mgroup[data-g="ctx"]', ["height", "padding", "gap", "border-radius", "background-color", "overflow", ...FILA]),
  uguale("margine.gruppo.vault", "nota", '#mtabs .mgroup[data-g="vault"]', ["height", "width", "padding", "gap", "border-radius", "background-color", ...FILA]),
  uguale("margine.luce", "nota", "#mtabs > .thumb", ["height", "top", ...CARTA]),
  uguale("margine.scheda.scelta", "nota", SCELTA, ["height", "min-width", "padding", "gap", "border-radius", "background-color", ...TESTO, ...FILA]),
  uguale("margine.scheda.scelta.nome", "nota", `${SCELTA} > span`, ["display", "max-width", "overflow", "text-overflow", ...TESTO]),
  uguale("margine.scheda.scelta.figura", "nota", `${SCELTA} > svg`, ["width", "height", "color"]),
  uguale("margine.scheda.altra", "nota", ALTRA, ["height", "width", "padding", "gap", "border-radius", "background-color", ...TESTO, ...FILA]),
  uguale("margine.scheda.altra.passaggio", "nota", ALTRA, ["color", "background-color"], { gesto: { tipo: "hover", prototipo: ALTRA, app: ALTRA } }),
  uguale("margine.aggiungi", "nota", '.insp-head [data-act="box-add"]', ["width", "height", "border-radius", "background-color", "color"]),
  // la pila e i riquadri
  { id: "margine.pila", vista: "nota", prototipo: "#stack-box > .mstack", app: "#stack-box > .mstack", proprieta: ["display", "flex-direction", "gap", "padding"] },
  uguale("margine.riquadro.contenuto", "nota", '.box[data-h="fit"]:not([hidden])', ["min-height", "display", "flex-direction", ...CARTA]),
  uguale("margine.riquadro.filo", "nota", '.box[data-h="fill"]:not([hidden])', ["min-height", "flex-grow", "flex-basis", ...CARTA]),
  uguale("margine.riquadro.testata", "nota", ".box:not([hidden]) .box-h", ["height", "margin", "padding", "gap", "border-radius", "background-color", "cursor", "touch-action", ...FILA]),
  uguale("margine.riquadro.testata.passaggio", "nota", ".box:not([hidden]) .box-h", ["background-color"], { gesto: { tipo: "hover", prototipo: ".box:not([hidden]) .box-h", app: ".box:not([hidden]) .box-h" } }),
  uguale("margine.maniglia", "nota", ".box:not([hidden]) .box-grip", ["width", "height", "border-radius", "background-color", "color", "cursor", "touch-action", ...FILA]),
  uguale("margine.maniglia.passaggio", "nota", ".box:not([hidden]) .box-grip", ["background-color", "color"], { gesto: { tipo: "hover", prototipo: ".box:not([hidden]) .box-grip", app: ".box:not([hidden]) .box-grip" } }),
  uguale("margine.maniglia.occhi", "nota", ".box:not([hidden]) .box-grip > .grip-eyes", ["opacity", "stroke", "stroke-linecap", "fill"]),
  uguale("margine.maniglia.occhi.passaggio", "nota", ".box:not([hidden]) .box-grip > .grip-eyes", ["opacity"], { gesto: { tipo: "hover", prototipo: ".box:not([hidden]) .box-h", app: ".box:not([hidden]) .box-h" } }),
  uguale("margine.riquadro.titolo", "nota", ".box:not([hidden]) .box-t", ["overflow", "text-overflow", "text-transform", ...TESTO]),
  uguale("margine.riquadro.numero", "nota", ".box:not([hidden]) .box-n", ["font-variant-numeric", ...TESTO]),
  uguale("margine.riquadro.altro", "nota", ".box:not([hidden]) .box-more", ["width", "height", "border-radius", "opacity", "color"]),
  uguale("margine.riquadro.altro.passaggio", "nota", ".box:not([hidden]) .box-more", ["opacity"], { gesto: { tipo: "hover", prototipo: ".box:not([hidden]) .box-h", app: ".box:not([hidden]) .box-h" } }),
  uguale("margine.riquadro.corpo", "nota", ".box:not([hidden]) .box-b", ["padding", "overflow-x", "overflow-y", "scrollbar-width"]),
  uguale("margine.riquadro.corpo.filo", "nota", '.box[data-h="fill"]:not([hidden]) > .box-b', ["padding", "overflow-y"]),
  uguale("margine.bordo", "nota", '.box[data-h="fit"]:not([hidden]) > .box-size', ["height", "left", "right", "bottom", "cursor", "touch-action"]),
  uguale("margine.bordo.linea", "nota", '.box[data-h="fit"]:not([hidden]) > .box-size::before', ["height", "top", "border-radius", "background-color", "opacity"]),
  uguale("margine.bordo.presa", "nota", '.box[data-h="fit"]:not([hidden]) > .box-size::after', ["width", "height", "bottom", "margin-left", "border-radius", "background-color", "opacity"]),
  uguale("margine.bordo.presa.filo", "nota", '.box[data-h="fill"]:not([hidden]) > .box-size::after', ["width", "height", "margin-left", "background-color", "opacity"]),
  // le righe
  { id: "margine.riga.titolo", vista: "nota", prototipo: ".insp-stack .tree-row:not(.lead):not([aria-current])", app: '.box-b[data-view-id="outline"] .ui-tree-label', proprieta: ["height", "border-radius", "color", "font-size", "font-weight"] },
  { id: "margine.riga.due", vista: "legami", prototipo: ".insp-stack .tree-row.two", app: '.box-b[data-view-id="backlinks"] .ui-list-item', proprieta: ["height", "padding", "column-gap", "border-radius", "background-color", "color", "font-size"] },
  { id: "margine.riga.due.nome", vista: "legami", prototipo: ".insp-stack .tree-row.two .row-two b", app: '.box-b[data-view-id="backlinks"] .ui-list-item-title', proprieta: ["color", "font-size", "font-weight", "overflow", "text-overflow"] },
  { id: "margine.riga.due.sotto", vista: "legami", prototipo: ".insp-stack .tree-row.two .row-two small", app: '.box-b[data-view-id="backlinks"] .ui-list-item-subtitle', proprieta: ["color", "font-size", "overflow", "text-overflow"] },
  { id: "margine.sezione", vista: "legami", prototipo: ".insp-stack .sub", app: '.box-b[data-view-id="backlinks"] .ui-section > summary', proprieta: ["height", "padding", "color", "font-size", "font-weight", "letter-spacing", "text-transform"] },
  // la scheda del Vault
  uguale("margine.vault.scelta", "vault", '#mtabs .mgroup[data-g="vault"] .mtab[aria-selected="true"]', ["width", "height", "padding", "background-color", "color"]),
  uguale("margine.vault.scelta.figura", "vault", '#mtabs .mgroup[data-g="vault"] .mtab[aria-selected="true"] > svg', ["color"]),
  uguale("margine.vault.bordo", "vault", '.box[data-h="fill"]:not([hidden]) > .box-size', ["height", "left", "right", "bottom"]),
  uguale("margine.sfuma", "basso", ".box[data-down] > .box-b", ["mask-image"]),
  uguale("margine.bordo.fuoco", "basso", ".box-size:focus-visible", ["outline-style", "outline-width"]),
  uguale("margine.bordo.fuoco.presa", "basso", ".box-size:focus-visible::after", ["width", "margin-left", "background-color", "opacity"]),
  // senza un file
  uguale("margine.nessun-file", "vuoto", "#mtabs .mnone", ["height", "padding", ...TESTO, "display", "align-items"]),
  uguale("margine.vuota", "vuoto", "#stack-empty", ["padding", "color", "font-size", "line-height"]),
  uguale("margine.vuota.titolo", "vuoto", "#stack-empty > b", ["display", "margin-bottom", "color", "font-size", "font-weight"]),
  // nome e figura
  uguale("margine.modifica", "modifica", "#mtabs .mtab.editing", ["height", "width", "padding", "gap", "overflow", "border-radius"]),
  uguale("margine.modifica.figura", "modifica", "#mtabs .mtab-ico", ["width", "height", "border-radius", "color", "display"]),
  uguale("margine.modifica.nome", "modifica", "#mtabs .mtab-in", ["width", "height", "padding", "border-radius", "background-color", ...TESTO]),
  uguale("margine.figure", "modifica", ".context-menu.icon-pick", ["display", "grid-template-columns", "gap", "padding", ...CARTA]),
  uguale("margine.figure.voce", "modifica", '.icon-pick button[aria-selected="false"]', ["width", "height", "padding", "border-radius", "background-color"]),
  uguale("margine.figure.voce.figura", "modifica", '.icon-pick button[aria-selected="false"] > svg', ["width", "height", "color"]),
  uguale("margine.figure.scelta", "modifica", '.icon-pick button[aria-selected="true"]', ["border-radius", "background-color"]),
  uguale("margine.figure.scelta.figura", "modifica", '.icon-pick button[aria-selected="true"] > svg', ["color"]),
  // il disegno
  { id: "margine.disegno.livelli", vista: "disegno", prototipo: '.box[data-box="svg-livelli"]', app: '.box[data-box="draw.layers"]', proprieta: ["min-height", "flex-grow", ...CARTA] },
  { id: "margine.disegno.design", vista: "disegno", prototipo: '.box[data-box="svg-design"]', app: '.box[data-box="draw.design"]', proprieta: ["min-height", "flex-grow", ...CARTA] },
  { id: "margine.disegno.storia", vista: "disegno", prototipo: '.box[data-box="svg-storia"]', app: '.box[data-box="draw.history"]', proprieta: ["min-height", "flex-grow", ...CARTA] },
  uguale("margine.disegno.scheda", "disegno", SCELTA, ["height", "padding", "color"]),
  // la guida e il riquadro in mano
  uguale("margine.guida", "guida", "#mguide > i", ["height", "top", "border-radius", "background-color"]),
  uguale("margine.guida.nome", "guida", "#mguide > span", ["right", "top", "padding", "border-radius", "background-color", "box-shadow", "white-space", ...TESTO]),
  uguale("margine.mano", "mano", ".fub-lift.up > .fub-lift-c", CARTA),
  uguale("margine.mano.posto", "mano", ".fub-slot", CARTA),
  uguale("margine.mano.dove", "mano-scheda", ".fub-lift-tags .to", ["padding", "border-radius", "background-color", ...TESTO]),
  { id: "margine.mano.scheda", vista: "mano-scheda", prototipo: `#mtabs .mtab[data-mtab="${PROTO.legami}"]`, app: `#mtabs .mtab[data-mtab="${APP.legami}"]`, proprieta: ["color", "background-color", "box-shadow"] },
];

export const DA_COPRIRE = [
  {
    id: "margine.disegno.risorse",
    prototipo: "",
    app: '.box[data-box="draw.resources"]',
    perche: "presente solo col Completo aperto nell'app, non nel prototipo",
  },
  {
    id: "margine.compiti",
    prototipo: '.box[data-box="compiti"] .tree-row',
    app: '.box[data-box="tasks"] .ui-checkbox',
    perche: "la riga di un compito è della vista Compiti (spunta, scadenza e nota), non del margine: nel prototipo è finta",
  },
  {
    id: "margine.titoletto",
    prototipo: ".insp-stack .sub",
    app: ".box-b .ui-heading",
    perche: "nessuna view del margine manda un `heading`: i titoli delle parti sono `ui-section > summary`, confrontati in «margine.sezione»",
  },
];

// ── le animazioni ──────────────────────────────────────────────────────────

const fermi = (page) => page.mouse.move(0, 0);
const passa = (selettore) => (page) => page.hover(selettore);
const inTutti = (id, scena, prepara, gesto, elementi) => ({
  id,
  prototipo: { prepara: async (page) => { await pronto(page); await prepara(page, PROTO); await fermi(page); }, gesto: (page) => gesto(page, PROTO) },
  app: { scena, prepara: async (page) => { await prepara(page, APP); await fermi(page); }, gesto: (page) => gesto(page, APP) },
  elementi: elementi.map(([nome, selettore, proprieta, altro]) => ({
    id: nome,
    ...(typeof selettore === "string" ? { prototipo: selettore, app: selettore } : { prototipo: selettore[0], app: selettore[1] }),
    proprieta,
    ...altro,
  })),
});
const niente = async () => {};
const scheda = (id) => [`#mtabs .mtab[data-mtab="${PROTO[id]}"]`, `#mtabs .mtab[data-mtab="${APP[id]}"]`];

export const ANIMAZIONI = [
  inTutti("margine.cambio-scheda", "margine-nota", niente, (page, lato) => scegli(page, lato.legami), [
    ["luce", "#mtabs > .thumb", ["geometria"]],
    ["lasciata", scheda("nota"), ["geometria", "color"]],
    ["scelta", scheda("legami"), ["geometria", "color"]],
    // Nell'app scorre la pila intera, nel prototipo ogni riquadro.
    ["riquadri", ['#stack > .box[data-box="legami"]', "#stack-box > .mstack"], ["geometria", "opacity"]],
  ]),
  inTutti(
    "margine.altezza",
    "margine-nota",
    (page, lato) => page.focus(`${lato.struttura} > .box-size`),
    (page) => page.keyboard.press("Home"),
    [
      ["struttura", [PROTO.struttura, APP.struttura], ["geometria"], { corsa: true }],
      ["cronologia", [PROTO.cronologia, APP.cronologia], ["geometria"], { corsa: true }],
    ],
  ),
  inTutti("margine.passaggio", "margine-nota", niente, passa(".box:not([hidden]) .box-h"), [
    ["testata", ".box:not([hidden]) .box-h", ["background-color"]],
    ["altro", ".box:not([hidden]) .box-more", ["opacity"]],
    ["occhi", ".box:not([hidden]) .box-grip > .grip-eyes", ["opacity"]],
    ["figura", ".box:not([hidden]) .box-grip > svg:not(.grip-eyes)", ["opacity"]],
  ]),
  inTutti("margine.maniglia", "margine-nota", niente, passa(".box:not([hidden]) .box-grip"), [
    ["maniglia", ".box:not([hidden]) .box-grip", ["background-color", "color"]],
    ["occhi", ".box:not([hidden]) .box-grip > .grip-eyes", ["geometria", "opacity"]],
  ]),
  inTutti("margine.bordo", "margine-nota", niente, passa('.box[data-h="fit"]:not([hidden]) > .box-size'), [
    ["linea", '.box[data-h="fit"]:not([hidden]) > .box-size::before', ["opacity", "background-color"]],
    ["presa", '.box[data-h="fit"]:not([hidden]) > .box-size::after', ["opacity", "background-color"]],
  ]),
  inTutti("margine.modifica", "margine-nota", niente, modifica, [["luce", "#mtabs > .thumb", ["geometria"]]]),
  inTutti("margine.figure", "margine-nota", modifica, (page) => premi(page, "#mtabs .mtab-ico"), [["griglia", ".context-menu.icon-pick", ["opacity"]]]),
];
