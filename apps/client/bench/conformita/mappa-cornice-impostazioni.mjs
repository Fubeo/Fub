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

/// Le card a scelta e le loro figure. Una voce e una sua scelta, dai due lati:
/// il simulatore chiama `system` ciò che nell'app è il valore vuoto, e `page`
/// ciò che è `file`.
const VOCE = {
  prototipo: (chiave) => `.set-item[data-k="${chiave}"]`,
  app: (chiave) => `.setting-row[data-setting-key="${chiave}"]`,
};
const CARD = {
  prototipo: (chiave, valore) => `${VOCE.prototipo(chiave)} .set-card[data-opt="${valore}"]`,
  app: (chiave, valore) => `${VOCE.app(chiave)} .setting-card[data-choice="${valore}"]`,
};

/// Ciò che lo stile calcolato non dice, scritto sull'elemento in una proprietà
/// che la mappa poi legge come le altre: quante card stanno nella prima fila
/// (`--affiancate`) e se il controllo copre il nome della voce (`--copre`).
/// Il gruppo delle card si trova dal genitore della prima.
async function misura(page, lato, { gruppi = [], righe = [] }) {
  await page.evaluate(
    ({ gruppi, righe, nome, controllo, card }) => {
      for (const voce of gruppi) {
        const tutte = [...document.querySelectorAll(`${voce} ${card}`)];
        const cima = tutte[0]?.getBoundingClientRect().top;
        const inFila = tutte.filter((c) => Math.abs(c.getBoundingClientRect().top - cima) < 1).length;
        tutte[0]?.parentElement.style.setProperty("--affiancate", String(inFila));
      }
      for (const voce of righe) {
        const riga = document.querySelector(voce);
        const testo = document.createRange();
        testo.selectNodeContents(riga.querySelector(nome));
        const a = testo.getBoundingClientRect();
        const b = riga.querySelector(controllo).getBoundingClientRect();
        const copre = a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1;
        riga.style.setProperty("--copre", copre ? "si" : "no");
      }
    },
    {
      gruppi: gruppi.map(VOCE[lato]),
      righe: righe.map(VOCE[lato]),
      ...(lato === "app"
        ? { nome: ".setting-text label", controllo: ".setting-control > *", card: ".setting-card" }
        : { nome: ".set-l b", controllo: ".knob, .set-c > *", card: ".set-card" }),
    },
  );
}

const CON_FIGURE = {
  colore: { attende: ["appearance.theme", "light"], gruppi: ["appearance.theme", "appearance.contrast", "appearance.diagram-style"] },
  editor: { attende: ["editor.toolbar", "completa"], gruppi: ["editor.toolbar", "editor.properties"] },
};
/// La voce col cursore e il nome più lungo, per lato: `editor.column_width` è
/// una voce del banco e nel simulatore non c'è.
const CURSORE = { prototipo: ["testo", "appearance.measure"], app: ["editor", "editor.column_width"] };

/// Una pagina con le sue card, dal lato detto.
const apriPagina = (lato, pagina) => async (page) => {
  const { attende, ...misure } = CON_FIGURE[pagina];
  if (lato === "prototipo") await page.click('.rail-foot [data-act="settings"]');
  await page.click(lato === "app" ? VOCE_APP(pagina) : VOCE_PROTOTIPO(pagina));
  await posa(page, CARD[lato](...attende), "");
  await misura(page, lato, misure);
};

/// La voce col cursore, col margine aperto. Nel simulatore i due cassetti sono
/// già aperti.
const apriCursore = (lato) => async (page) => {
  const [pagina, chiave] = CURSORE[lato];
  if (lato === "prototipo") await page.click('.rail-foot [data-act="settings"]');
  else if ((await page.getAttribute("#toggle-inspector", "aria-pressed")) !== "true") await page.click("#toggle-inspector");
  await page.click(lato === "app" ? VOCE_APP(pagina) : VOCE_PROTOTIPO(pagina));
  await posa(page, VOCE[lato](chiave), "");
  await misura(page, lato, { righe: [chiave] });
};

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
  colore: {
    stati: TUTTI,
    prototipo: { prepara: apriPagina("prototipo", "colore") },
    app: { scena: "settings", prepara: apriPagina("app", "colore") },
  },
  editor: {
    stati: TUTTI,
    prototipo: { prepara: apriPagina("prototipo", "editor") },
    app: { scena: "settings", query: "toolbar=compatta", prepara: apriPagina("app", "editor") },
  },
  /// Il foglio delle impostazioni stretto dal margine aperto.
  margine: {
    stati: ["chiaro-1280"],
    prototipo: { prepara: apriCursore("prototipo") },
    app: { scena: "settings", prepara: apriCursore("app") },
  },
};

const TESTO = ["color", "font-size", "font-weight"];

/// Un pezzo dentro la card di una scelta. `valore` è `[prototipo, app]` dove i
/// due lati lo chiamano in un altro modo.
const inCard = (id, vista, chiave, valore, dentro, proprieta) => {
  const [p, a] = [valore].flat().length === 2 ? valore : [valore, valore];
  const [dp, da] = Array.isArray(dentro) ? dentro : [dentro, dentro];
  return {
    id: `impostazioni.${id}`,
    vista,
    prototipo: `${CARD.prototipo(chiave, p)}${dp}`,
    app: `${CARD.app(chiave, a)}${da}`,
    proprieta,
  };
};
const FIGURA = [" .set-art", " > .setting-card-art"];
const RIQUADRO = ["display", "background-color"];
const FORMA = ["width", "height", "border-radius", "background-color", "box-shadow"];
const STILI_DIAGRAMMI = ["armonia", "acquerello", "aurora", "blueprint", "inchiostro"];
/// Quante card stanno in fila.
const fila = (id, vista, chiave) => ({
  id: `impostazioni.${id}`,
  vista,
  prototipo: `${VOCE.prototipo(chiave)} .set-cards`,
  app: `${VOCE.app(chiave)} .setting-cards`,
  proprieta: ["--affiancate", "display", "gap"],
});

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
  {
    id: "impostazioni.scelta-segno",
    vista: "spazio",
    prototipo: `${SCELTA_PROTOTIPO} > [data-v="compact"] > svg`,
    app: `${SCELTA_APP} > [data-choice="compact"] > svg`,
    proprieta: ["width", "height", "margin-left", "opacity"],
  },
  // Il cursore di una misura non sta mai sopra il suo nome.
  {
    id: "impostazioni.misura-nome",
    vista: "margine",
    prototipo: VOCE.prototipo(CURSORE.prototipo[1]),
    app: VOCE.app(CURSORE.app[1]),
    proprieta: ["--copre"],
  },
  fila("luce-fila", "colore", "appearance.theme"),
  fila("contrasto-fila", "colore", "appearance.contrast"),
  fila("diagrammi-fila", "colore", "appearance.diagram-style"),
  fila("barra-fila", "editor", "editor.toolbar"),
  fila("proprieta-fila", "editor", "editor.properties"),
  inCard("card", "colore", "appearance.contrast", "high", "", [
    "display", "gap", "padding-top", "padding-right", "padding-bottom", "padding-left", "border-radius",
    "background-color", "box-shadow", "transition-property", "transition-duration",
  ]),
  inCard("card-nome", "colore", "appearance.contrast", "high", [" > b", " > .setting-card-label"], [
    "padding-top", "padding-left", "line-height", ...TESTO,
  ]),
  inCard("card-nota", "colore", "appearance.diagram-style", "armonia", [" > small", " > .setting-card-note"], [
    "padding-left", "line-height", ...TESTO,
  ]),
  // La scelta: fondo, filo e segno.
  {
    id: "impostazioni.card-scelta",
    vista: "colore",
    prototipo: `${VOCE.prototipo("appearance.contrast")} .set-card[aria-checked="true"]`,
    app: `${VOCE.app("appearance.contrast")} .setting-card[aria-checked="true"]`,
    proprieta: ["background-color", "box-shadow"],
  },
  {
    id: "impostazioni.card-segno",
    vista: "colore",
    prototipo: `${VOCE.prototipo("appearance.contrast")} .set-card[aria-checked="true"]::after`,
    app: `${VOCE.app("appearance.contrast")} .setting-card[aria-checked="true"]::before`,
    proprieta: ["position", "top", "right", "width", "height", "border-radius", "background-color", "box-shadow"],
  },
  // Il riquadro che nel simulatore sta attorno alla figura (`.set-fig`) e nella
  // app è la figura stessa.
  inCard("figura-riquadro", "colore", "appearance.contrast", "high", [" > .set-fig", " > .setting-card-art"], ["overflow-x", "border-radius", "box-shadow"]),
  inCard("luce-figura", "colore", "appearance.theme", "light", FIGURA, [...RIQUADRO, "aspect-ratio"]),
  inCard("luce-finestra", "colore", "appearance.theme", "dark", [" .pw-sheet", " .pw-sheet"], ["display", "overflow-x"]),
  inCard("luce-sistema", "colore", "appearance.theme", ["system", ""], [" .pw + .pw", " .pw + .pw"], ["position", "clip-path"]),
  inCard("contrasto-sistema", "colore", "appearance.contrast", ["system", ""], [" .pw + .pw", " .pw + .pw"], ["position", "clip-path"]),
  ...STILI_DIAGRAMMI.flatMap((stile) => [
    inCard(`diagramma-${stile}`, "colore", "appearance.diagram-style", stile, FIGURA, [...RIQUADRO, "height", "background-image", "background-size"]),
    ...[1, 2, 3].map((n) =>
      inCard(`diagramma-${stile}-${n}`, "colore", "appearance.diagram-style", stile, ` i:nth-of-type(${n})`, FORMA)),
    inCard(`diagramma-${stile}-filo`, "colore", "appearance.diagram-style", stile, " s", ["width", "height", "background-color"]),
  ]),
  ...[["auto", "auto"], ["page", "file"], ["adapted", "adattato"]].flatMap((valore) => [
    inCard(`documento-${valore[1]}`, "colore", "appearance.content-look", valore, FIGURA, [...RIQUADRO, "height"]),
    inCard(`documento-${valore[1]}-foglio`, "colore", "appearance.content-look", valore, [" .set-art > i", " > .setting-card-art > i"], [
      ...FORMA, "margin-top", "background-image", "color",
    ]),
  ]),
  ...["completa", "compatta"].flatMap((valore) => [
    inCard(`barra-${valore}`, "editor", "editor.toolbar", valore, FIGURA, [...RIQUADRO, "height", "gap", "padding-left"]),
    inCard(`barra-${valore}-fila`, "editor", "editor.toolbar", valore, [" .set-art > span", " > .setting-card-art > span"], ["height", "border-radius", "background-color", "box-shadow", "gap"]),
    inCard(`barra-${valore}-comando`, "editor", "editor.toolbar", valore, [" .set-art > span > i", " > .setting-card-art > span > i"], FORMA),
  ]),
  ...["visible", "source"].map((valore) =>
    inCard(`proprieta-${valore}`, "editor", "editor.properties", valore, FIGURA, [...RIQUADRO, "height", "gap", "padding-left"])),
  inCard("proprieta-valore", "editor", "editor.properties", "visible", " i u:last-child", ["height", "border-radius", "background-color", "opacity"]),
  inCard("proprieta-codice", "editor", "editor.properties", "source", " code", [
    "font-family", "line-height", "background-color", "padding-left", ...TESTO,
  ]),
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
  ),
];

export const DA_COPRIRE = [];
