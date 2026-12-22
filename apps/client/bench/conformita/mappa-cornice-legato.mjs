// La mappa di conformità e delle animazioni dello scorrimento legato e della
// ripresa (`piano/cornice-margine`, T16): la catena nella testata del riquadro
// e la pillola «Ripreso… · Dall'inizio».
//
// Il prototipo è lo stesso delle altre mappe della cornice; catena e pillola
// non cambiano con la larghezza della finestra, e si guardano a 1280. La barra
// di lettura di un PDF e il «letto» del cambio file sono di T18.
import { TRADUZIONE, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-legato");
export { TRADUZIONE };
export const TRADUZIONI = { interfaccia: TRADUZIONE };

export const STATI = {
  "chiaro-1280": { luce: "light", prototipo: { luce: "light", larghezza: "piena" }, finestra: { width: 1280, height: 800 } },
  "scuro-1280": { luce: "dark", prototipo: { luce: "dark", larghezza: "piena" }, finestra: { width: 1280, height: 800 } },
};
const TUTTI = Object.keys(STATI);

// ── i gesti ────────────────────────────────────────────────────────────────

const NOTA = "Guida/Sintassi di Fub.md";
const CATENA = ".lk-btn:not([hidden])";
const PILLOLA = ".rp-pill";
const BOTTONE = `${PILLOLA} > button`;

const fermi = (page) => page.mouse.move(0, 0);
/// Il clic va dal DOM: qui conta che cosa fa la catena, non dove sta.
const lega = async (page) => {
  await page.locator(CATENA).first().evaluate((el) => el.click());
  await page.waitForSelector('.lk-btn[aria-pressed="true"]');
};

/// La stessa nota in due riquadri.
const due = {
  prototipo: async (page) => {
    await page.evaluate(() => {
      const { focus, splitPane } = window.__fub;
      splitPane(focus(), focus().active, "right");
    });
    await page.waitForSelector(CATENA);
    await fermi(page);
  },
  app: async (page) => {
    await page.evaluate(async (nota) => {
      const { openDocument } = await import("/src/state/document-controller.ts");
      const { openDocumentBeside } = await import("/src/state/document-controller-open.ts");
      await openDocument(nota);
      await openDocumentBeside(nota, "row");
    }, NOTA);
    await page.waitForSelector(CATENA);
    await fermi(page);
  },
};

const aspettaPillola = async (page) => {
  await page.waitForSelector(PILLOLA);
  // Col puntatore sopra il conto alla rovescia dei 4 s riparte da sé.
  await page.hover(`${PILLOLA} > span`);
};
/// Il gesto che fa comparire la pillola: tornare su un file lasciato lontano
/// dall'inizio. Il PDF lungo del prototipo è già a pagina 37.
const torna = {
  prototipo: (page) => page.evaluate(() => window.__fub.show("pdf-lungo")),
  app: (page) =>
    page.evaluate(async (nota) => {
      const { openDocument } = await import("/src/state/document-controller.ts");
      await openDocument(nota);
    }, NOTA),
};
async function lascia(page) {
  await page.evaluate(async (nota) => {
    const { openDocument } = await import("/src/state/document-controller.ts");
    await openDocument(nota);
  }, NOTA);
  // La nota si apre in lettura o in scrittura: scorre chi si vede.
  const foglio = page.locator(".pane.focus .pane-editor :is(.cm-scroller, .pane-preview)").filter({ visible: true }).first();
  await foglio.waitFor();
  await page.waitForTimeout(400);
  await foglio.evaluate((el) => { el.scrollTop = 600; });
  // Il punto si segna 160 ms dopo l'ultimo scorrimento.
  await page.waitForTimeout(400);
  // Una scheda ancora aperta torna com'era, senza pillola (`parkSurface`): la
  // ripresa è di un file chiuso e riaperto.
  await page.locator('.pane.focus .pane-head [data-act="pane-close"]').click();
  await page.waitForFunction(() => !document.querySelector(".pane.focus .ph-name")?.textContent.includes("Sintassi"));
  await page.waitForTimeout(200);
}

export const VISTE = {
  catena: {
    stati: TUTTI,
    prototipo: { prepara: due.prototipo },
    app: { scena: "margine-nota", prepara: due.app },
  },
  "catena-accesa": {
    stati: TUTTI,
    prototipo: { prepara: async (page) => { await due.prototipo(page); await lega(page); } },
    app: { scena: "margine-nota", prepara: async (page) => { await due.app(page); await lega(page); } },
  },
  pillola: {
    stati: TUTTI,
    prototipo: { prepara: async (page) => { await torna.prototipo(page); await aspettaPillola(page); } },
    app: { scena: "margine-nota", prepara: async (page) => { await lascia(page); await torna.app(page); await aspettaPillola(page); } },
  },
};

// ── i pezzi ────────────────────────────────────────────────────────────────

const FILA = ["display", "align-items", "justify-content"];
const uguale = (id, vista, selettore, proprieta, gesto) => ({
  id,
  vista,
  prototipo: selettore,
  app: selettore,
  proprieta,
  ...(gesto ? { gesto: { tipo: gesto, prototipo: selettore, app: selettore } } : {}),
});
const ACCESA = '.lk-btn[aria-pressed="true"]';

export const PEZZI = [
  uguale("legato.catena", "catena", CATENA, ["width", "height", "border-radius", "background-color", "color", ...FILA]),
  uguale("legato.catena.figura", "catena", `${CATENA} > svg`, ["width", "height", "stroke-width"]),
  uguale("legato.catena.passaggio", "catena", CATENA, ["background-color", "color"], "hover"),
  uguale("legato.catena.accesa", "catena-accesa", ACCESA, ["background-color", "color"]),
  uguale("legato.catena.accesa.passaggio", "catena-accesa", ACCESA, ["background-color", "color"], "hover"),
  uguale("legato.pillola", "pillola", PILLOLA, [
    "position", "bottom", "z-index", "gap", "max-width", "height", "padding", "border-radius", "background-color", "color",
    "font", "white-space", "box-shadow", "display", "align-items",
  ]),
  uguale("legato.pillola.testo", "pillola", `${PILLOLA} > span`, ["overflow", "text-overflow", "font-variant-numeric", "color"]),
  uguale("legato.pillola.bottone", "pillola", BOTTONE, ["height", "padding", "border-radius", "background-color", "color", "font-weight", "font-size"]),
  uguale("legato.pillola.bottone.passaggio", "pillola", BOTTONE, ["background-color"], "hover"),
  uguale("legato.pillola.bottone.fuoco", "pillola", BOTTONE, ["outline-style", "outline-width", "outline-color", "outline-offset"], "focus"),
];

// ── le animazioni ──────────────────────────────────────────────────────────

export const ANIMAZIONI = [
  {
    id: "legato.pillola.arriva",
    prototipo: { prepara: fermi, gesto: torna.prototipo, attende: PILLOLA },
    app: { scena: "margine-nota", prepara: lascia, gesto: torna.app, attende: PILLOLA },
    elementi: [{ id: "pillola", prototipo: PILLOLA, app: PILLOLA, proprieta: ["opacity", "geometria"] }],
  },
  {
    id: "legato.pillola.via",
    prototipo: { prepara: async (page) => { await torna.prototipo(page); await aspettaPillola(page); }, gesto: (page) => page.click(BOTTONE) },
    app: {
      scena: "margine-nota",
      prepara: async (page) => { await lascia(page); await torna.app(page); await aspettaPillola(page); },
      gesto: (page) => page.click(BOTTONE),
    },
    // In moto ridotto se ne va di colpo: non resta niente da misurare.
    elementi: [{ id: "pillola", moti: ["pieno"], svanisce: true, prototipo: PILLOLA, app: PILLOLA, proprieta: ["opacity"] }],
  },
];
