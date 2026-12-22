// La mappa di conformità e animazioni del calendario nel margine
// (`piano/cornice-margine`, T17): la testata del mese, i foglietti dei giorni
// (righe scritte, anello di oggi, giorno scelto e aperto, casella dei compiti)
// e l'agenda sotto il mese; il cambio di mese e la nota che nasce.
//
// I due calendari non hanno le stesse date (nel prototipo oggi è il 21
// novembre, nel banco il 19), ma gli stessi stati: i pezzi si cercano per
// stato (`data-note`, `data-task`…), non per giorno. Il pulsante «Azioni» di
// una riga (`.row-act`) nell'app non c'è: è escluso dal registro del piano.
import { TRADUZIONE, TRADUZIONI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-calendario");
export { TRADUZIONE, TRADUZIONI };

/// Il margine sta aperto accanto al foglio solo a finestra piena.
const finestra = { width: 1280, height: 800 };
export const STATI = {
  "chiaro-1280": { luce: "light", prototipo: { luce: "light", larghezza: "piena" }, finestra },
  "scuro-1280": { luce: "dark", prototipo: { luce: "dark", larghezza: "piena" }, finestra },
};
const TUTTI = Object.keys(STATI);

const giorno = (data) => `.cal-day[data-day="2026-11-${data}"]`;

/// Sceglie un giorno e aspetta che il mese ridisegnato lo dica.
async function scegli(page, dove, data) {
  await page.click(`${dove} ${giorno(data)}`);
  await page.waitForSelector(`${dove} ${giorno(data)}[data-sel]`);
  await page.mouse.move(0, 0);
}

const P = "#stack";
const A = "#right-pane";

async function agendaPrototipo(page) {
  await page.click('#mtabs .mgroup[data-g="vault"] .mtab >> nth=0');
  await page.waitForSelector(`${P} .cal-grid .cal-day`);
  await page.mouse.move(0, 0);
}
const agendaApp = (page) => page.waitForSelector(`${A} .cal-grid .cal-day`);

/// Il mese con tutti gli stati insieme: il compito di oggi fatto, un giorno
/// con la nota aperta e un giorno vuoto scelto.
async function mesePrototipo(page) {
  await agendaPrototipo(page);
  // Oggi può avere più di un compito: il vault del simulatore ne porta altri.
  const fatti = page.locator(`${P} .cal-day[data-today][data-task="done"]`);
  for (let i = 0; i < 8 && (await fatti.count()) === 0; i += 1) {
    await page.click(`${P} .cal ~ .tree-row[data-todo]:not([data-done])`);
    await page.waitForTimeout(100);
  }
  await fatti.waitFor();
  await scegli(page, P, "09");
  await page.waitForSelector(`${P} ${giorno("09")}[data-open]`);
  await scegli(page, P, "11");
}
async function meseApp(page) {
  await agendaApp(page);
  await page.click(`${A} .cal-agenda .tree-row:not([data-done]) > .row-box`);
  await page.waitForSelector(`${A} .cal-day[data-today][data-task="done"]`);
  await scegli(page, A, "11");
}

const vista = (prepara, app) => ({
  stati: TUTTI,
  prototipo: { prepara },
  app: { scena: "margine-vault", prepara: app },
});

export const VISTE = {
  /// Il mese, e sotto l'agenda di un giorno senza nota.
  mese: vista(mesePrototipo, meseApp),
  /// Com'è all'apertura: oggi scelto, la sua nota, il suo compito e «In arrivo».
  oggi: vista(agendaPrototipo, agendaApp),
  /// Un giorno passato con un compito ancora aperto.
  ritardo: vista(
    async (page) => { await agendaPrototipo(page); await scegli(page, P, "20"); },
    async (page) => { await agendaApp(page); await scegli(page, A, "12"); },
  ),
  /// Il compito di oggi spuntato.
  fatto: vista(
    async (page) => {
      await agendaPrototipo(page);
      await page.click(`${P} .cal ~ .tree-row[data-todo]:not([data-done])`);
      await page.waitForSelector(`${P} .tree-row[data-done]`);
      await page.mouse.move(0, 0);
    },
    agendaApp,
  ),
};

const TESTO = ["color", "font-size", "font-weight", "font-style", "text-transform", "letter-spacing"];
const GRIGLIA = ["display", "align-items", "justify-items", "row-gap", "column-gap"];
const FONDO = ["background-color", "background-image"];
const RIGA = ["display", "align-items", "height", "column-gap", "padding", "border-radius", "background-color", "color", "font-size", "font-weight", "white-space", "cursor", "outline-offset"];
const CASELLA = ["display", "place-items", "width", "height", "padding", "border-width", "border-radius", "background-color", "box-shadow", "color"];

/// Un pezzo che dai due lati ha lo stesso selettore dentro il margine.
const pezzo = (vista, id, selettore, proprieta, altro = {}) => ({
  id: `calendario.${id}`,
  vista,
  prototipo: `${P} ${selettore}`,
  app: `${A} ${selettore}`,
  proprieta,
  ...altro,
});
/// Lo stesso, nell'agenda: nel prototipo le righe seguono il mese, nell'app
/// stanno in `.cal-agenda`.
const agenda = (vista, id, selettore, proprieta, altro = {}) => ({
  ...pezzo(vista, `agenda.${id}`, selettore, proprieta, altro),
  prototipo: `${P} .cal ~ ${selettore}`,
  app: `${A} .cal-agenda ${selettore}`,
});
const sopra = (selettore) => ({ gesto: { tipo: "hover", prototipo: `${P} ${selettore}`, app: `${A} ${selettore}` } });

/// Un foglietto semplice: nota, dentro il mese, né oggi né scelto né aperto.
const NOTA = ".cal-day[data-note]:not([data-today]):not([data-sel]):not([data-open]):not([data-out])";
const VUOTO = ".cal-day:not([data-note]):not([data-sel]):not([data-out]):not([data-task])";

export const PEZZI = [
  // La testata del mese.
  pezzo("mese", "mese", ".cal", ["padding", "position"]),
  pezzo("mese", "testata", ".cal-head", ["display", "align-items", "column-gap", "height", "padding"]),
  pezzo("mese", "testata.spazio", ".cal-head .grow", ["flex-grow", "flex-shrink", "flex-basis"]),
  pezzo("mese", "titolo", ".cal-title", [...TESTO, "line-height", "white-space"]),
  pezzo("mese", "anno", ".cal-title span", ["color", "font-weight"]),
  pezzo("mese", "freccia", '[data-cal-nav="1"]', ["width", "height", "border-radius", "background-color", "color"]),
  pezzo("mese", "oggi", ".cal-now", ["height", "padding", "border-width", "border-radius", "background-color", ...TESTO]),
  pezzo("mese", "oggi-sopra", ".cal-now", ["background-color", "color"], sopra(".cal-now")),
  // La griglia.
  pezzo("mese", "griglia", ".cal-grid", ["display", "row-gap", "column-gap"]),
  pezzo("mese", "settimana", ".cal-row:not(.cal-dow)", ["display", "row-gap", "column-gap", "height"]),
  pezzo("mese", "giorni", ".cal-dow [role=columnheader]", ["display", "place-items", "height", "line-height", ...TESTO]),
  pezzo("mese", "numero-settimana", ".cal-row:not(.cal-dow) .cal-wk", ["display", "place-items", "width", "line-height", "opacity", ...TESTO]),
  // I giorni.
  pezzo("mese", "vuoto", VUOTO, ["display", "width", "height", "padding", "border-width", "border-radius", "box-shadow", "clip-path", "line-height", "font-variant-numeric", "outline-offset", "cursor", ...FONDO, ...TESTO]),
  pezzo("mese", "vuoto-sopra", VUOTO, ["background-color", "color", "transform", "filter"], sopra(VUOTO)),
  pezzo("mese", "vuoto.numero", `${VUOTO} .n`, ["position", "display", "place-items", "top", "height", "opacity"]),
  pezzo("mese", "nota", NOTA, ["height", "border-radius", "box-shadow", "clip-path", ...FONDO, ...TESTO]),
  pezzo("mese", "nota-sopra", NOTA, ["background-color", "box-shadow", "filter", "transform"], sopra(NOTA)),
  pezzo("mese", "nota.angolo", `${NOTA}::after`, ["position", "top", "right", "width", "height", "border-bottom-left-radius", "opacity", ...FONDO]),
  ...[1, 2, 3].map((n) =>
    pezzo("mese", `righe.${n}`, `.cal-day[data-note]:not([data-out]) .ln:nth-of-type(${n})`, ["position", "top", "left", "height", "border-radius", "background-color", "opacity"]),
  ),
  pezzo("mese", "oggi-giorno.numero", ".cal-day[data-today] .n", ["color", "font-weight"]),
  pezzo("mese", "oggi-giorno.anello", ".cal-day[data-today] .n::before", ["position", "width", "height", "margin", "border-radius", "mask-image", ...FONDO]),
  pezzo("mese", "scelto", ".cal-day[data-sel]", ["color", "box-shadow", ...FONDO]),
  pezzo("mese", "scelto.tacca", ".cal-day[data-sel]::before", ["position", "left", "width", "height", "margin-top", "border-radius", "background-color"]),
  pezzo("oggi", "scelto-nota", ".cal-day[data-sel][data-note]", ["box-shadow", "clip-path", ...FONDO]),
  pezzo("mese", "aperto.numero", ".cal-day[data-open] .n", ["color", "font-weight"]),
  pezzo("mese", "fuori", ".cal-day[data-out]:not([data-note])", ["color", "opacity", ...FONDO]),
  pezzo("mese", "fuori.numero", ".cal-day[data-out] .n", ["color", "opacity"]),
  pezzo("mese", "fuori.compito", ".cal-day[data-out] .tk", ["opacity", "box-shadow"]),
  pezzo("mese", "compito.ritardo", '.cal-day[data-task="late"] .tk', ["position", "right", "bottom", "width", "height", "border-radius", "box-shadow", "background-color", "opacity"]),
  pezzo("mese", "compito.aperto", '.cal-day[data-task="open"]:not([data-out]) .tk', ["width", "height", "border-radius", "box-shadow", "background-color", "opacity"]),
  pezzo("mese", "compito.fatto", '.cal-day[data-task="done"] .tk', ["width", "height", "border-radius", "box-shadow", "background-color", "opacity"]),
  // L'agenda.
  agenda("oggi", "giorno", ".sec", ["display", "align-items", "height", "column-gap", "margin-top", "padding", "line-height", "white-space", ...TESTO]),
  agenda("oggi", "giorno.quando", ".sec .n", ["color", "font-size", "font-weight", "letter-spacing", "font-variant-numeric"]),
  agenda("oggi", "arrivo", ".sec ~ .sec", ["height", "margin-top", "padding", ...TESTO]),
  { ...agenda("oggi", "nota", ".tree-row", RIGA), prototipo: `${P} .cal ~ .tree-row[data-nid]`, app: `${A} .cal-agenda .tree-row:not(:has(.row-box))` },
  { ...agenda("oggi", "nota.figura", ".tree-row > svg", ["width", "height", "color", "stroke-width"]), prototipo: `${P} .cal ~ .tree-row[data-nid] > svg` },
  agenda("oggi", "riga-sopra", ".tree-row", ["background-color"], {
    gesto: { tipo: "hover", prototipo: `${P} .cal ~ .tree-row`, app: `${A} .cal-agenda .tree-row` },
  }),
  agenda("mese", "crea", "[data-day-new]", RIGA),
  agenda("mese", "crea.figura", "[data-day-new] > svg", ["width", "height", "color", "stroke-width"]),
  agenda("mese", "crea.nome", "[data-day-new] .row-name", ["color", "flex-grow", "overflow-x", "text-overflow", "text-decoration-line"]),
  agenda("oggi", "compito", ".tree-row:not([data-done]):has(.row-box)", RIGA),
  agenda("oggi", "compito.casella", ".tree-row:not([data-done]) .row-box", CASELLA),
  agenda("oggi", "compito.spunta", ".tree-row:not([data-done]) .row-box svg", ["width", "height", "opacity"]),
  agenda("oggi", "compito.quando", ".tree-row:not([data-done]) .row-count", ["color", "font-size", "font-weight", "font-variant-numeric"]),
  agenda("ritardo", "ritardo.quando", ".tree-row .row-count.late", ["color", "font-size", "font-variant-numeric"]),
  agenda("fatto", "fatto.casella", ".tree-row[data-done] .row-box", CASELLA),
  agenda("fatto", "fatto.spunta", ".tree-row[data-done] .row-box svg", ["width", "height", "opacity", "stroke-width"]),
  agenda("fatto", "fatto.nome", ".tree-row[data-done] .row-name", ["color", "text-decoration-line", "text-decoration-color"]),
];

export const DA_COPRIRE = [];

/// Il passaggio del puntatore: fondo, inchiostro e il foglietto che si alza.
const passaggio = (id, selettore, proprieta) => ({
  id: `calendario.${id}`,
  stati: TUTTI,
  prototipo: { prepara: mesePrototipo, gesto: (page) => page.hover(`${P} ${selettore}`) },
  app: { scena: "margine-vault", prepara: meseApp, gesto: (page) => page.hover(`${A} ${selettore}`) },
  elementi: [{ id: "elemento", prototipo: `${P} ${selettore}`, app: `${A} ${selettore}`, proprieta }],
});

export const ANIMAZIONI = [
  /// Il mese dopo entra da destra: 12 px e opacità, molla `soft`.
  {
    id: "calendario.mese",
    stati: TUTTI,
    prototipo: {
      prepara: agendaPrototipo,
      gesto: (page) => page.click(`${P} [data-cal-nav="1"]`),
      attende: `${P} .cal-grid[aria-label^="Dicembre"]`,
    },
    app: {
      scena: "margine-vault",
      prepara: agendaApp,
      gesto: (page) => page.click(`${A} [data-cal-nav="1"]`),
      attende: `${A} .cal-grid[aria-label^="Dicembre"]`,
    },
    elementi: [{ id: "griglia", prototipo: `${P} .cal-grid`, app: `${A} .cal-grid`, proprieta: ["geometria", "opacity"] }],
  },
  /// La nota del giorno nasce: il foglietto cresce da 0,8, molla `soft`. Il
  /// vault del simulatore ha un modello per la nota del giorno, e con quello la
  /// creazione passa da un'altra strada (`obNewDaily`) che il moto non lo fa: si
  /// toglie il modello e si misura `newDaily`, la strada del calendario.
  {
    id: "calendario.nota-nuova",
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await page.evaluate(() => { window.__fub.OBS.cfg["daily-notes"].template = ""; });
        await agendaPrototipo(page);
        await scegli(page, P, "11");
      },
      gesto: (page) => page.click(`${P} [data-day-new]`),
      attende: `${P} ${giorno("11")}[data-note]`,
    },
    app: {
      scena: "margine-vault",
      prepara: async (page) => { await agendaApp(page); await scegli(page, A, "11"); },
      gesto: (page) => page.click(`${A} [data-day-new]`),
      attende: `${A} ${giorno("11")}[data-note]`,
    },
    elementi: [{ id: "foglietto", prototipo: `${P} ${giorno("11")}`, app: `${A} ${giorno("11")}`, proprieta: ["geometria"] }],
  },
  passaggio("oggi-sopra", ".cal-now", ["background-color", "color"]),
  passaggio("vuoto-sopra", VUOTO, ["background-color"]),
  passaggio("nota-sopra", NOTA, ["geometria"]),
];

export const DA_COPRIRE_ANIMAZIONI = [];
