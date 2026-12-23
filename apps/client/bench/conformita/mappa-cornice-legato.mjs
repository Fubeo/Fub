// La mappa di conformità e delle animazioni dello scorrimento legato e della
// ripresa (`piano/cornice-margine`, T16 e T18): la catena nella testata del
// riquadro, la pillola «Ripreso… · Dall'inizio», la barra di lettura di un PDF
// e il «letto» del cambio file.
//
// Il prototipo è lo stesso delle altre mappe della cornice; questi pezzi non
// cambiano con la larghezza della finestra, e si guardano a 1280.
import { PDF_LUNGO } from "../scene/shell-pdf.mjs";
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

/// Il PDF lungo, letto fino a pagina 38 in tutti e due.
const BARRA = ".ph-doc > .rp-bar";
const leggi = {
  prototipo: async (page) => {
    await page.evaluate(() => window.__fub.show("pdf-lungo"));
    // Il ramo non ha il motore del PDF né il file: il documento resta in errore.
    // Gli si dicono le pagine (240, come in `piano/cornice-pdf`), e la riga la
    // disegna il prototipo (`rpHead`), ridisegnando le testate.
    await page.waitForFunction(() => window.__fub.pdfDoc("pdf-lungo").state === "failed");
    await page.evaluate(() => {
      const { pdfDoc, setPut } = window.__fub;
      Object.assign(pdfDoc("pdf-lungo"), { state: "ready", n: 240 });
      setPut("files.read-progress", false);
      setPut("files.read-progress", true);
    });
    await page.waitForSelector(BARRA);
    await fermi(page);
  },
  app: async (page) => {
    await page.waitForSelector(BARRA);
    await fermi(page);
  },
};
/// Lo stesso PDF in due riquadri: uno solo è a fuoco.
const leggiDue = {
  prototipo: async (page) => {
    await leggi.prototipo(page);
    await page.evaluate(() => {
      const { focus, splitPane } = window.__fub;
      splitPane(focus(), focus().active, "right");
    });
    await page.waitForSelector(`.pane:not([data-focus]) ${BARRA}`);
    await fermi(page);
  },
  app: async (page) => {
    await leggi.app(page);
    await page.evaluate(async (pdf) => {
      const { openDocumentBeside } = await import("/src/state/document-controller-open.ts");
      await openDocumentBeside(pdf, "row");
    }, PDF_LUNGO);
    await page.waitForSelector(`.pane:not([data-focus]) ${BARRA}`);
    await fermi(page);
  },
};
/// La tavola dei file aperti, sul PDF lungo: è il file a fuoco, il primo
/// dell'elenco, e la tavola si apre sul secondo.
const sulPrimo = async (page) => {
  await page.waitForSelector(".sw-card");
  await page.locator('.sw-row[data-i="0"]').dispatchEvent("pointermove", { bubbles: true });
  await page.waitForSelector(".sw-prev .sw-read");
};
const tavola = {
  prototipo: async (page) => {
    await leggi.prototipo(page);
    await page.evaluate(() => window.__fub.openSwitcher());
    await sulPrimo(page);
  },
  app: async (page) => {
    await leggi.app(page);
    await page.evaluate(async () => {
      const { openTabSwitcher } = await import("/src/shells/scrittoio/tab-switcher/tab-switcher.ts");
      openTabSwitcher();
    });
    await sulPrimo(page);
  },
};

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
  lettura: {
    stati: TUTTI,
    prototipo: { prepara: leggi.prototipo },
    app: { scena: "legato-lettura", prepara: leggi.app },
  },
  "lettura-due": {
    stati: TUTTI,
    prototipo: { prepara: leggiDue.prototipo },
    app: { scena: "legato-lettura", prepara: leggiDue.app },
  },
  "lettura-tavola": {
    stati: TUTTI,
    prototipo: { prepara: tavola.prototipo },
    app: { scena: "legato-lettura", prepara: tavola.app },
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
const RIGA = ["position", "left", "right", "bottom", "height", "border-radius", "background-image", "opacity", "pointer-events"];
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
  uguale("legato.lettura", "lettura", `.pane[data-focus] ${BARRA}`, RIGA),
  uguale("legato.lettura.fuori-fuoco", "lettura-due", `.pane:not([data-focus]) ${BARRA}`, RIGA),
  uguale("legato.lettura.tavola", "lettura-tavola", ".sw-prev .sw-read", ["color", "font-variant-numeric", "font-size", "font-weight"]),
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
