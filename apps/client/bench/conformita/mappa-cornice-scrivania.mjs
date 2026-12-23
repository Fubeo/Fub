// La mappa di conformità e delle animazioni della Scrivania e del foglio vuoto
// (`piano/cornice-margine`, T16): la testata, i gesti per cominciare, le due
// colonne, i cinque riquadri, «Rimetti:» e la pagina di un foglio senza file.
//
// Il prototipo è lo stesso delle altre mappe della cornice. Il foglio dell'app
// sta dalla stessa parte delle soglie del prototipo (`@container desk`, 680 e
// 620) a due misure: con le colonne accanto («1280») e una sotto l'altra
// («760»). A 760 il prototipo tiene aperta la colonna di sinistra e il suo
// foglio scende sotto i 620; l'app a 760 la chiude e resta a due colonne: per
// lo stesso foglio stretto la sua finestra è di 660.
//
// Restano fuori la tabella della Base, che nel prototipo è finta (`.d-base`) e
// nell'app è la Base vera (`fub:base`), e il gruppo «Bozze» del foglio vuoto,
// che nel prototipo non c'è. Il mese ha la sua mappa
// (`mappa-cornice-calendario.mjs`): qui si guarda solo dove sta.
import { TRADUZIONE, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-scrivania");
export { TRADUZIONE };
export const TRADUZIONI = { interfaccia: TRADUZIONE };

export const STATI = {
  "chiaro-1280": { luce: "light", prototipo: { luce: "light", larghezza: "piena" }, finestra: { width: 1280, height: 800 } },
  "scuro-1280": { luce: "dark", prototipo: { luce: "dark", larghezza: "piena" }, finestra: { width: 1280, height: 800 } },
  "chiaro-760": { luce: "light", prototipo: { luce: "light", larghezza: "760" }, finestra: { width: 660, height: 800 } },
  "scuro-760": { luce: "dark", prototipo: { luce: "dark", larghezza: "760" }, finestra: { width: 660, height: 800 } },
};
const TUTTI = Object.keys(STATI);
const LARGHI = ["chiaro-1280", "scuro-1280"];
const STRETTI = ["chiaro-760", "scuro-760"];

// ── i gesti ────────────────────────────────────────────────────────────────

const fermi = (page) => page.mouse.move(0, 0);

/// La Scrivania del prototipo, dalla sua voce nel binario. Il clic va dal DOM:
/// a 760 il cassetto può coprirla.
async function apri(page) {
  await page.locator('#views-ribbon [data-panel="scrivania"]').first().evaluate((el) => el.click());
  await page.waitForSelector(".desk-view .tile .d-card");
  await fermi(page);
}
/// Il mese è l'ultimo a disegnarsi, e la Base arriva da sé: si aspetta la tabella.
async function pronta(page) {
  await page.waitForSelector(".desk-view .tile .d-card");
  await page.waitForFunction(() => document.querySelector('.tile[data-tile="base"] .box-rows')?.childElementCount > 1);
  await fermi(page);
}
/// Ogni riquadro tolto, dal menu «…» come fa una persona.
async function togliTutti(page) {
  await page.evaluate(() => {
    const { DESK } = window.__fub;
    DESK.cols[0].length = 0;
    DESK.cols[1].length = 0;
  });
  // La Scrivania si ridisegna quando ci si torna.
  await page.evaluate(() => window.__fub.show("allestimento"));
  await page.locator('#views-ribbon [data-panel="scrivania"]').first().evaluate((el) => el.click());
  await page.waitForSelector(".desk-view .d-empty:not([hidden])");
  await fermi(page);
}
async function chiudiTutto(page) {
  await page.evaluate(() => {
    const { BUF, closeBuf } = window.__fub;
    for (const id of [...BUF]) closeBuf(id);
  });
  await page.waitForSelector(".e-page .d-row");
  await fermi(page);
}
/// Nell'app: una nota, poi chiuse tutte le linguette. La scena è quella con la
/// Scrivania fra le viste, perché «Apri la Scrivania» c'è solo se c'è lei.
async function chiudiSchede(page) {
  await page.evaluate(async () => {
    const { openDocument } = await import("/src/state/document-controller.ts");
    await openDocument("Guida/Sintassi di Fub.md");
  });
  await page.locator(".pane.focus .pane-editor :is(.cm-content, .pane-preview)").filter({ visible: true }).first().waitFor();
  const chiudi = page.locator('.pane.focus .pane-head [data-act="pane-close"]:not([disabled]), .pane.focus .tab-close').filter({ visible: true });
  while ((await chiudi.count()) > 0) await chiudi.first().click();
  await page.waitForSelector(".pane.focus .sheet-desk .d-row");
  await fermi(page);
}

/// Più appuntate di quante ce ne stiano, e un compito di oggi già fatto.
async function folta(page) {
  await page.evaluate(() => { window.__fub.DESK.rows = 1; });
  await apri(page);
  await page.locator('.tile[data-tile="tasks"] .d-task').last().evaluate((el) => el.click());
  await page.waitForSelector(".d-task[data-done]");
  await fermi(page);
}

export const VISTE = {
  "scrivania-folta": {
    stati: LARGHI,
    prototipo: { prepara: folta },
    app: { scena: "scrivania", prepara: pronta },
  },
  scrivania: {
    stati: TUTTI,
    prototipo: { prepara: apri },
    app: { scena: "scrivania", prepara: pronta },
  },
  "scrivania-nessuno": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await togliTutti(page); } },
    app: { scena: "scrivania-nessuno" },
  },
  "foglio-vuoto": {
    stati: LARGHI,
    prototipo: { prepara: chiudiTutto },
    app: { scena: "scrivania", prepara: chiudiSchede },
  },
};

// ── i pezzi ────────────────────────────────────────────────────────────────

const FILA = ["display", "align-items", "justify-content"];
const CARTA = ["border-radius", "background-color", "box-shadow"];
const TESTO = ["color", "font"];
/// L'emoji di una nota, al posto della figura.
const EMOJI = ["width", "flex-grow", "flex-shrink", "text-align", "font-size", "line-height"];
const CARATTERE = ["letter-spacing", "text-transform"];
const uguale = (id, vista, selettore, proprieta, altro = {}) => ({ id, vista, prototipo: selettore, app: selettore, proprieta, ...altro });
const passaggio = (id, vista, selettore, proprieta, altro = {}) =>
  uguale(id, vista, selettore, proprieta, { gesto: { tipo: "hover", prototipo: selettore, app: selettore }, ...altro });

const SCHEDA = ".d-card";
const RIGA = '.tile[data-tile="recent"] .d-row';
const COMPITO = '.tile[data-tile="tasks"] .d-task:not([data-done])';
const GESTO = ".d-page .d-act:not(.primary)";

export const PEZZI = [
  // la pagina e la testata
  uguale("scrivania.pagina", "scrivania", ".d-page", ["max-width", "padding"]),
  uguale("scrivania.data", "scrivania", ".d-page .d-eyebrow", ["margin", ...TESTO, ...CARATTERE]),
  uguale("scrivania.settimana", "scrivania", ".d-page .d-eyebrow > span", ["margin-left", "opacity", ...TESTO, ...CARATTERE]),
  uguale("scrivania.titolo", "scrivania", ".d-title", ["margin", "letter-spacing", ...TESTO]),
  uguale("scrivania.riassunto", "scrivania", ".d-lead", ["margin", "max-width", "white-space", "color", "font-size"]),
  // i gesti per cominciare
  uguale("scrivania.gesti", "scrivania", ".d-page .d-acts", ["display", "flex-wrap", "gap", "margin"]),
  uguale("scrivania.gesto.primo", "scrivania", ".d-page .d-act.primary", ["height", "padding", "gap", ...CARTA, ...TESTO, ...FILA]),
  uguale("scrivania.gesto.primo.figura", "scrivania", ".d-page .d-act.primary > svg", ["width", "height", "color", "stroke-width"]),
  passaggio("scrivania.gesto.primo.passaggio", "scrivania", ".d-page .d-act.primary", ["background-color", "color"]),
  uguale("scrivania.gesto", "scrivania", GESTO, ["height", "padding", "gap", ...CARTA, ...TESTO, ...FILA]),
  uguale("scrivania.gesto.figura", "scrivania", `${GESTO} > svg`, ["width", "height", "color", "stroke-width"]),
  uguale("scrivania.gesto.tasto", "scrivania", ".d-page .d-act > kbd", ["margin-left", "padding", "border-top-width", "background-color", ...TESTO]),
  passaggio("scrivania.gesto.passaggio", "scrivania", GESTO, ["background-color"]),
  // le due colonne
  uguale("scrivania.colonne", "scrivania", ".d-board", ["display", "flex-direction", "align-items", "gap"]),
  uguale("scrivania.colonna", "scrivania", ".d-col", ["display", "flex-direction", "flex-grow", "flex-basis", "gap", "min-height"]),
  uguale("scrivania.divisore", "scrivania", ".d-split", ["width", "top", "bottom", "cursor", "touch-action", "z-index"], { stati: LARGHI }),
  uguale("scrivania.divisore.linea", "scrivania", ".d-split::after", ["width", "left", "top", "bottom", "border-radius", "background-color", "opacity"], { stati: LARGHI }),
  // i riquadri
  uguale("scrivania.riquadro", "scrivania", ".tile", CARTA),
  uguale("scrivania.riquadro.testata", "scrivania", ".tile > .box-h", ["height", "margin", "padding", "gap", "border-radius", "background-color", "touch-action", ...FILA]),
  uguale("scrivania.riquadro.nome", "scrivania", ".tile .box-t", TESTO),
  uguale("scrivania.riquadro.numero", "scrivania", '.tile[data-tile="pinned"] .box-n', TESTO),
  uguale("scrivania.riquadro.corpo", "scrivania", ".tile > .box-b", ["padding", "overflow-x", "overflow-y"]),
  // le appuntate
  uguale("scrivania.schede", "scrivania", ".d-cards", ["display", "gap", "padding"]),
  uguale("scrivania.scheda", "scrivania", SCHEDA, ["display", "gap", "align-content", "min-height", "padding", "text-align", ...CARTA]),
  passaggio("scrivania.scheda.passaggio", "scrivania", SCHEDA, ["transform", "box-shadow"]),
  uguale("scrivania.scheda.testata", "scrivania", ".d-card-h", ["gap", "display", "align-items"]),
  uguale("scrivania.scheda.figura", "scrivania", ".d-card-h > svg", ["width", "height", "color", "stroke-width"]),
  uguale("scrivania.scheda.emoji", "scrivania", ".d-card-h > .emo", EMOJI),
  uguale("scrivania.scheda.titolo", "scrivania", ".d-card-h > b", ["overflow", "text-overflow", "white-space", ...TESTO]),
  uguale("scrivania.scheda.estratto", "scrivania", ".d-card-p", ["display", "-webkit-line-clamp", "overflow", "color", "font-size", "line-height"]),
  uguale("scrivania.scheda.cartella", "scrivania", ".d-card > small", ["color", "font-size", "opacity"]),
  // le righe
  uguale("scrivania.riga", "scrivania", RIGA, ["min-height", "gap", "padding", "border-radius", "background-color", "color", "font-size", "cursor", ...FILA]),
  passaggio("scrivania.riga.passaggio", "scrivania", RIGA, ["background-color"]),
  uguale("scrivania.riga.figura", "scrivania", `${RIGA} > svg`, ["width", "height", "color", "stroke-width"]),
  uguale("scrivania.riga.emoji", "scrivania", `${RIGA} > .emo`, EMOJI),
  uguale("scrivania.riga.nome", "scrivania", `${RIGA} > .d-name`, ["flex-grow", "overflow", "text-overflow", "color"]),
  uguale("scrivania.riga.nota", "scrivania", `${RIGA} > small`, ["max-width", "color", "font-size", "font-variant-numeric"]),
  uguale("scrivania.compito", "scrivania", COMPITO, ["min-height", "gap", "padding", "border-radius", "background-color", "color", "font-size", ...FILA]),
  passaggio("scrivania.compito.passaggio", "scrivania", COMPITO, ["background-color"]),
  uguale("scrivania.compito.casella", "scrivania", `${COMPITO} > .row-box`, ["width", "height", "border-radius", "background-color", "box-shadow"]),
  uguale("scrivania.compito.spunta", "scrivania", `${COMPITO} > .row-box > svg`, ["width", "height", "opacity", "stroke-width"]),
  uguale("scrivania.compito.ritardo", "scrivania", ".d-task .late", ["color", "font-size"]),
  uguale("scrivania.sottotitolo", "scrivania", ".d-sub", ["height", "padding", "color", "font-size", "font-weight", "display", "align-items"]),
  uguale("scrivania.compito.fatto", "scrivania-folta", ".d-task[data-done] .d-name", ["color", "text-decoration-line", "text-decoration-color"]),
  uguale("scrivania.compito.fatto.casella", "scrivania-folta", ".d-task[data-done] > .row-box", ["background-color", "box-shadow"]),
  uguale("scrivania.compito.fatto.spunta", "scrivania-folta", ".d-task[data-done] > .row-box > svg", ["width", "height", "opacity", "color"]),
  uguale("scrivania.altri", "scrivania-folta", ".d-more", ["padding", "color", "font-size"]),
  // la Base
  uguale("scrivania.base.testata", "scrivania", ".d-base-h", ["display", "align-items", "gap", "padding"]),
  uguale("scrivania.base.spazio", "scrivania", ".d-base-h > .grow", ["flex-grow", "flex-basis"]),
  uguale("scrivania.base.scelta", "scrivania", ".d-pick", ["height", "padding", "gap", "border-radius", "background-color", "color", "font-size", ...FILA]),
  uguale("scrivania.base.scelta.nome", "scrivania", ".d-pick > b", ["font-weight", "color"]),
  uguale("scrivania.base.scelta.figura", "scrivania", ".d-pick > svg:first-child", ["width", "height", "color", "stroke-width"]),
  uguale("scrivania.base.scelta.freccia", "scrivania", ".d-pick > svg:last-child", ["width", "height", "color", "stroke-width"]),
  passaggio("scrivania.base.scelta.passaggio", "scrivania", ".d-pick", ["background-color"]),
  uguale("scrivania.base.apri", "scrivania", ".d-base-h .d-link", ["height", "padding", "border-radius", "color", "font-size", "font-weight", "background-color"]),
  passaggio("scrivania.base.apri.passaggio", "scrivania", ".d-base-h .d-link", ["background-color"]),
  // tutto tolto
  uguale("scrivania.vuota", "scrivania-nessuno", ".d-empty", ["margin-top", "padding", "color", "font-size", "line-height"]),
  uguale("scrivania.vuota.titolo", "scrivania-nessuno", ".d-empty > b", ["display", "color", "font-size", "font-weight"]),
  uguale("scrivania.rimetti", "scrivania-nessuno", ".d-back", ["display", "flex-wrap", "align-items", "gap", "margin-top", "color", "font-size"]),
  uguale("scrivania.rimetti.voce", "scrivania-nessuno", ".d-chip", ["height", "padding", "gap", "color", "font-size", ...CARTA, ...FILA]),
  uguale("scrivania.rimetti.voce.figura", "scrivania-nessuno", ".d-chip > svg", ["width", "height", "color", "stroke-width"]),
  passaggio("scrivania.rimetti.voce.passaggio", "scrivania-nessuno", ".d-chip", ["background-color"]),
  // il foglio vuoto
  uguale("vuoto.pagina", "foglio-vuoto", ".e-page", ["max-width", "padding-left", "padding-right", "padding-bottom"]),
  uguale("vuoto.data", "foglio-vuoto", ".e-page > .d-eyebrow", ["margin", "text-align", ...TESTO, ...CARATTERE]),
  uguale("vuoto.titolo", "foglio-vuoto", ".e-title", ["margin", "letter-spacing", "text-wrap", "text-align", ...TESTO]),
  uguale("vuoto.gesti", "foglio-vuoto", ".e-page > .d-acts", ["display", "flex-wrap", "gap", "margin"]),
  uguale("vuoto.gesto.primo", "foglio-vuoto", ".e-page .d-act.primary", ["height", "padding", "gap", ...CARTA, ...TESTO]),
  uguale("vuoto.gesto", "foglio-vuoto", ".e-page .d-act:not(.primary)", ["height", "padding", "gap", ...CARTA, ...TESTO]),
  uguale("vuoto.gruppi", "foglio-vuoto", ".e-groups", ["display", "column-gap", "row-gap"]),
  uguale("vuoto.gruppo.titolo", "foglio-vuoto", ".e-group > h2", ["height", "margin", "padding", "display", "align-items", ...TESTO, ...CARATTERE]),
  uguale("vuoto.riga", "foglio-vuoto", ".e-group .d-row", ["min-height", "gap", "padding", "border-radius", "background-color", "color", "font-size", ...FILA]),
  passaggio("vuoto.riga.passaggio", "foglio-vuoto", ".e-group .d-row", ["background-color"]),
  uguale("vuoto.riga.figura", "foglio-vuoto", ".e-group .d-row > svg", ["width", "height", "color", "stroke-width"]),
  uguale("vuoto.riga.emoji", "foglio-vuoto", ".e-group .d-row > .emo", EMOJI),
  uguale("vuoto.riga.nota", "foglio-vuoto", ".e-group .d-row > small", ["max-width", "color", "font-size"]),
  uguale("vuoto.scrivania", "foglio-vuoto", ".e-desk", ["height", "margin-top", "padding", "gap", "border-radius", "color", "font-size", "font-weight", ...FILA]),
  uguale("vuoto.scrivania.figura", "foglio-vuoto", ".e-desk > svg", ["width", "height", "color", "stroke-width"]),
];

export const DA_COPRIRE = [
  {
    id: "scrivania.base.tabella",
    prototipo: ".d-base",
    app: '.tile[data-tile="base"] .base-view',
    perche: "la tabella del prototipo è finta; nell'app è la Base vera (`fub:base`), con la sua pelle e la sua mappa",
  },
  {
    id: "vuoto.bozze",
    prototipo: "",
    app: '.e-group [data-key^="draft:"]',
    perche: "il gruppo «Bozze» c'è solo nell'app, che recupera le note non salvate (D10 del piano)",
  },
];

// ── le animazioni ──────────────────────────────────────────────────────────

const inTutti = (id, prepara, gesto, elementi) => ({
  id,
  prototipo: { prepara: async (page) => { await apri(page); await prepara(page); }, gesto },
  app: { scena: "scrivania", prepara: async (page) => { await pronta(page); await prepara(page); }, gesto },
  elementi: elementi.map(([nome, selettore, proprieta, altro]) => ({ id: nome, prototipo: selettore, app: selettore, proprieta, ...altro })),
});
const niente = async () => {};
const APPUNTATE = '.tile[data-tile="pinned"]';

/// Apre il menu del riquadro e aspetta che si sia posato.
async function menu(page) {
  await page.locator(`${APPUNTATE} [data-tile-menu]`).evaluate((el) => el.click());
  await page.waitForSelector(".context-menu button");
}
const compatto = (page) =>
  page.evaluate(() => [...document.querySelectorAll(".context-menu button")].find((b) => b.textContent.startsWith("Compatto")).click());
async function spostaDivisore(page) {
  await page.focus(".d-split");
  for (let i = 0; i < 3; i += 1) await page.keyboard.press("ArrowRight");
}
/// Il fuoco sulla presa, e il primo riquadro scende di un posto: dove arriva
/// dipende da quanto è alto il vicino, e la corsa è la stessa.
const presa = (page) => page.focus(`${APPUNTATE} .box-grip`);
const scende = (page) => page.keyboard.press("Control+Shift+ArrowDown");
async function premuto(page) {
  await page.hover(GESTO);
  await page.mouse.down();
}

export const ANIMAZIONI = [
  inTutti("scrivania.altezza", menu, compatto, [["appuntate", APPUNTATE, ["geometria"], { corsa: true }]]),
  inTutti("scrivania.divisore", spostaDivisore, (page) => page.locator(".d-split").dispatchEvent("dblclick"), [
    ["colonna", ".d-col", ["geometria"], { corsa: true }],
  ]),
  inTutti("scrivania.sposta", presa, scende, [["appuntate", APPUNTATE, ["geometria"], { corsa: true }]]),
  inTutti("scrivania.scheda", niente, (page) => page.hover(SCHEDA), [["scheda", SCHEDA, ["geometria"]]]),
  inTutti("scrivania.gesto", (page) => page.hover(GESTO), premuto, [["gesto", GESTO, ["geometria"]]]),
];
