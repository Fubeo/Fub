// La mappa di conformità e animazioni delle impostazioni
// (`piano/cornice-impostazioni`, T13): la colonna delle pagine con la guida che
// scivola, la ricerca in cima alla colonna e la scelta breve a segmenti. Il
// resto delle impostazioni non sta qui.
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

async function posa(page, scelta) {
  await page.waitForSelector(`${scelta} > .thumb`);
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
};

const TESTO = ["color", "font-size", "font-weight"];

export const PEZZI = [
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
