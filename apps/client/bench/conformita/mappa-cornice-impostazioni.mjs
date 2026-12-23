// La mappa di conformità e animazioni delle impostazioni
// (`piano/cornice-impostazioni`, T13 e T14): il pannello a tutto foglio nella sua
// linguetta, la colonna delle pagine con la guida che
// scivola, la ricerca in cima alla colonna, la scelta breve a segmenti, la fascia
// dell'anteprima e i campioni dei caratteri. Il resto delle impostazioni non sta
// qui.
//
// Il telefono non ha uno stato: il simulatore non lo disegna. Le impostazioni lì
// sono la stessa linguetta a tutto foglio, e le guarda la scena `mobile-settings`.
//
// La tacca della guida che si allunga mentre corre non è fra le animazioni: è
// uno pseudo-elemento, di cui il banco non ha il riquadro, e parte e arriva
// alla stessa misura, quindi non ha un progresso. La prova `glider.test.ts`,
// coi numeri del prototipo.
import { PROTOTIPO as PROTOTIPO_CORNICE, STATI as STATI_CORNICE, TRADUZIONE, TRADUZIONI } from "./cornice/comuni.mjs";

export const PROTOTIPO = {
  ...PROTOTIPO_CORNICE,
  nome: "cornice-impostazioni",
  ramo: "piano/cornice-impostazioni",
};
export { TRADUZIONE, TRADUZIONI };

const larga = (luce) => ({ luce, prototipo: { luce, larghezza: "piena" }, finestra: { width: 1280, height: 800 } });

/// Larga e stretta. La larga non è la 1100 della cornice: nel simulatore le
/// impostazioni stanno nel foglio, fra i due cassetti, e a 1100 la colonna
/// delle pagine è già una fila in alto (contenitore sotto i 640 px).
export const STATI = {
  "chiaro-1280": larga("light"),
  "scuro-1280": larga("dark"),
  "chiaro-760": STATI_CORNICE["chiaro-760"],
  "scuro-760": STATI_CORNICE["scuro-760"],
};
const TUTTI = Object.keys(STATI);

/// Gli stati con la colonna delle pagine di lato. A 760 px le pagine stanno in
/// una fila in alto e la guida non c'è.
const LARGHI = TUTTI.filter((stato) => stato.endsWith("-1280"));

const VOCE_PROTOTIPO = (pagina) => `.set-nav [data-set-page="${pagina}"]`;
const VOCE_APP = (pagina) => `#settings-tabs [data-settings-page="${pagina}"]`;
const SCELTA_PROTOTIPO = '[data-set-seg="appearance.density"]';
const SCELTA_APP = '.setting-segmented[id="setting-appearance.density"]';

const fermo = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/// La pagina «Barre e spazio», che ha la densità, col puntatore altrove.
async function apriPrototipo(page) {
  await page.click('.rail-foot [data-act="settings"]');
  await page.click(VOCE_PROTOTIPO("spazio"));
  await posa(page, SCELTA_PROTOTIPO);
}

async function apriApp(page) {
  await page.click(VOCE_APP("spazio"));
  await posa(page, SCELTA_APP);
}

/// Per la corsa del foglietto, che si misura in pixel. Le opzioni della densità
/// nel simulatore hanno un piccolo segno (`.sg`) che l'app non disegna ancora:
/// senza toglierlo le opzioni sono più larghe e il foglietto parte da un altro
/// punto, qualunque sia la corsa.
async function apriSenzaSegni(page) {
  await page.addStyleTag({ content: `${SCELTA_PROTOTIPO} .sg { display: none; }` });
  await apriPrototipo(page);
}

/// La pagina «Caratteri e testo», coi campioni dei caratteri.
const CARD_PROTOTIPO = '.set-item[data-k="appearance.font"] .set-card[data-opt="newsreader"]';
const CARD_APP = '[id="setting-appearance.font"] > [data-choice="newsreader"]';

async function apriCaratteriPrototipo(page) {
  await page.click('.rail-foot [data-act="settings"]');
  await page.click(VOCE_PROTOTIPO("testo"));
  await posa(page, CARD_PROTOTIPO, "");
}

async function apriCaratteriApp(page) {
  await page.click(VOCE_APP("testo"));
  await posa(page, CARD_APP, "");
}

async function posa(page, scelta, dentro = " > .thumb") {
  await page.waitForSelector(`${scelta}${dentro}`);
  await page.locator(scelta).evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.mouse.move(0, 0);
  await page.waitForTimeout(700);
  await fermo(page);
}

export const VISTE = {
  spazio: {
    stati: TUTTI,
    prototipo: { prepara: apriPrototipo },
    app: { scena: "settings", prepara: apriApp },
  },
  caratteri: {
    stati: TUTTI,
    prototipo: { prepara: apriCaratteriPrototipo },
    app: { scena: "settings", prepara: apriCaratteriApp },
  },
};

const TESTO = ["color", "font-size", "font-weight"];

export const PEZZI = [
  {
    id: "impostazioni.pannello",
    vista: "spazio",
    prototipo: ".settings",
    app: "#settings-panel",
    proprieta: [
      "position",
      "top",
      "right",
      "bottom",
      "left",
      "margin-top",
      "border-top-width",
      "border-radius",
      "box-shadow",
      "background-color",
    ],
  },
  {
    id: "impostazioni.pagina",
    vista: "spazio",
    prototipo: VOCE_PROTOTIPO("editor"),
    app: VOCE_APP("editor"),
    proprieta: [
      "height",
      "padding-left",
      "padding-right",
      "gap",
      "border-radius",
      "background-color",
      "transition-property",
      "transition-duration",
      ...TESTO,
    ],
  },
  {
    id: "impostazioni.pagina-icona",
    vista: "spazio",
    prototipo: `${VOCE_PROTOTIPO("editor")} > .ico`,
    app: `${VOCE_APP("editor")} > .settings-tab-icon`,
    proprieta: ["width", "height", "color"],
  },
  {
    id: "impostazioni.pagina-corrente-icona",
    vista: "spazio",
    prototipo: `${VOCE_PROTOTIPO("spazio")} > .ico`,
    app: `${VOCE_APP("spazio")} > .settings-tab-icon`,
    proprieta: ["color"],
  },
  {
    id: "impostazioni.pagina-corrente-nome",
    vista: "spazio",
    prototipo: `${VOCE_PROTOTIPO("spazio")} > .row-name`,
    app: `${VOCE_APP("spazio")} > .settings-tab-label`,
    proprieta: TESTO,
  },
  {
    id: "impostazioni.guida",
    vista: "spazio",
    stati: LARGHI,
    prototipo: "#set-glide",
    app: ".settings-tab-glide",
    proprieta: [
      "height",
      "border-radius",
      "background-color",
      "opacity",
      "pointer-events",
      "transition-property",
      "transition-duration",
    ],
  },
  {
    id: "impostazioni.guida-tacca",
    vista: "spazio",
    stati: LARGHI,
    prototipo: "#set-glide::before",
    app: ".settings-tab-glide::before",
    proprieta: ["left", "top", "width", "height", "margin-top", "border-radius", "background-color"],
  },
  {
    id: "impostazioni.ricerca",
    vista: "spazio",
    prototipo: ".set-nav > .set-find",
    app: ".settings-nav .settings-search",
    proprieta: ["height", "border-radius", "background-color", "box-shadow", "transition-duration"],
  },
  {
    id: "impostazioni.scelta",
    vista: "spazio",
    prototipo: SCELTA_PROTOTIPO,
    app: SCELTA_APP,
    proprieta: ["display", "height", "gap", "padding-top", "padding-left", "border-radius", "background-color"],
  },
  {
    id: "impostazioni.scelta-opzione",
    vista: "spazio",
    prototipo: `${SCELTA_PROTOTIPO} > [aria-checked="false"]`,
    app: `${SCELTA_APP} > [aria-checked="false"]`,
    proprieta: ["height", "min-width", "padding-left", "padding-right", "border-radius", "background-color", ...TESTO],
  },
  {
    id: "impostazioni.scelta-opzione-scelta",
    vista: "spazio",
    prototipo: `${SCELTA_PROTOTIPO} > [aria-checked="true"]`,
    app: `${SCELTA_APP} > [aria-checked="true"]`,
    proprieta: ["background-color", ...TESTO],
  },
  {
    id: "impostazioni.scelta-foglietto",
    vista: "spazio",
    prototipo: `${SCELTA_PROTOTIPO} > .thumb`,
    app: `${SCELTA_APP} > .thumb`,
    proprieta: ["top", "height", "border-radius", "background-color", "box-shadow"],
  },
  {
    id: "impostazioni.fascia",
    vista: "spazio",
    prototipo: ".set-pv",
    app: ".set-pv",
    proprieta: ["position", "display", "grid-template-columns", "background-color"],
  },
  {
    id: "impostazioni.fascia-chiudi",
    vista: "spazio",
    prototipo: ".set-pv .pv-fold",
    app: ".set-pv .pv-fold",
    proprieta: ["width", "height", "margin-right", "border-radius", "color"],
  },
  {
    id: "impostazioni.campione",
    vista: "caratteri",
    prototipo: `${CARD_PROTOTIPO} .set-art`,
    app: `${CARD_APP} > .setting-card-art`,
    proprieta: ["display", "height", "gap", "background-color", "color", "font-family"],
  },
  {
    id: "impostazioni.campione-grande",
    vista: "caratteri",
    prototipo: `${CARD_PROTOTIPO} .set-art > b`,
    app: `${CARD_APP} .setting-face-big`,
    proprieta: ["line-height", "font-family", ...TESTO],
  },
  {
    id: "impostazioni.campione-riga",
    vista: "caratteri",
    prototipo: `${CARD_PROTOTIPO} .set-art > i`,
    app: `${CARD_APP} .setting-face-line`,
    proprieta: ["font-style", "white-space", "font-family", ...TESTO],
  },
];

/// Una voce che parte dalla pagina «Barre e spazio» già aperta.
const voce = (id, gesto, elementi, prepara = apriPrototipo) => ({
  id,
  stati: LARGHI,
  prototipo: { prepara, gesto: (page) => gesto(page, "prototipo"), attende: elementi[0].prototipo },
  app: { scena: "settings", prepara: apriApp, gesto: (page) => gesto(page, "app"), attende: elementi[0].app },
  elementi,
});

export const ANIMAZIONI = [
  voce(
    "impostazioni.guida.corsa",
    (page, lato) => page.click(lato === "app" ? VOCE_APP("scrivi") : VOCE_PROTOTIPO("scrivi")),
    [{ id: "guida", prototipo: "#set-glide", app: ".settings-tab-glide", proprieta: ["geometria"] }],
  ),
  voce(
    "impostazioni.pagina.hover",
    (page, lato) => page.hover(lato === "app" ? VOCE_APP("editor") : VOCE_PROTOTIPO("editor")),
    [{ id: "pagina", prototipo: VOCE_PROTOTIPO("editor"), app: VOCE_APP("editor"), proprieta: ["background-color"] }],
  ),
  voce(
    "impostazioni.scelta.corsa",
    (page, lato) => page.click(lato === "app" ? `${SCELTA_APP} > [data-choice="compact"]` : `${SCELTA_PROTOTIPO} > [data-v="compact"]`),
    [{ id: "foglietto", prototipo: `${SCELTA_PROTOTIPO} > .thumb`, app: `${SCELTA_APP} > .thumb`, proprieta: ["geometria"] }],
    apriSenzaSegni,
  ),
];

export const DA_COPRIRE = [];
