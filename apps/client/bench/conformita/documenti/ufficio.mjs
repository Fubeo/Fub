// La mappa dei documenti, area «ufficio» (T9 del piano `piano/cornice-office`):
// il vassoio comune del documento e del foglio (`office.css`, `office.js`
// del simulatore) e i suoi riquadri. Un pezzo di `mappa-documenti.mjs`.
//
// Dal lato del simulatore il vassoio è quello della lettera aperta; dal lato
// dell'app è la pagina del kit (scena `kit-documenti`, che nasce con T9), che
// mostra ogni stato in un contenitore `[data-kit-of=…]` (`kit()` di
// `comuni.mjs`) con le voci dello spec del documento del simulatore
// (`dxBarSpec`: gli stessi `data-c` e `data-sec`). La pelle dello zoom
// (`.pdv-z*`) è quella del PDF (`skin/pdf.css`), come nel simulatore.
import { P, LARGHI, ALLINEAMENTO, DIMENSIONI, apri, clic, kit, modo, oggetto, scegli, sezione } from "./comuni.mjs";

const SCENA = "kit-documenti";

export const VISTE = {
  /// Il vassoio a riposo, largo: la sezione Home scelta.
  "ufficio-vassoio": {
    stati: LARGHI,
    prototipo: { prepara: (page) => apri(page) },
    app: { scena: SCENA },
  },
  /// Il vassoio stretto: tre documenti affiancati (`openBeside`), così il
  /// riquadro col fuoco scende sotto i 520 px (`OF_TIGHT`).
  "ufficio-stretto": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        for (const id of ["docx-verbale", "docx-revisioni"]) await page.evaluate((id) => window.__fub.openBeside(id), id);
        await page.waitForSelector(`${P} .of-bar[data-tight]`);
      },
    },
    app: { scena: SCENA },
  },
  /// Il vassoio che tace (la Lettura): `data-quiet` e la riga `.of-say`.
  "ufficio-quieto": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await modo(page, "lettura"); } },
    app: { scena: SCENA },
  },
  /// La sezione contestuale di un oggetto preso, coi comandi a testo.
  "ufficio-contesto": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await oggetto(page, { tipo: "img" }); } },
    app: { scena: SCENA },
  },
  /// Un elenco aperto da un campo: la dimensione del carattere della sezione
  /// Home, un elenco generico. Quello degli stili (`.dx-stl`) alza le voci a
  /// 36 px ed è mappato a parte (`moduli.stili-voce`).
  "ufficio-elenco": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await scegli(page, "olio su tela");
        await clic(page, `${P} .of-f[data-c="size"]`);
        await page.waitForSelector(".of-pop.of-list");
      },
    },
    app: {
      scena: SCENA,
      // Il riquadro si apre col clic vero sul comando del suo vassoio.
      prepara: async (page) => {
        await page.click(`${kit("elenco")} .of-f[data-c="size"]`);
        await page.waitForSelector(`${kit("elenco")} .of-pop.of-list`);
      },
    },
  },
  /// La tavolozza aperta dalla freccia del colore del testo.
  "ufficio-colori": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await clic(page, `${P} .of-arr[data-c="ink"]`);
        await page.waitForSelector(".of-pop.of-colors");
      },
    },
    app: {
      scena: SCENA,
      // Il riquadro si apre col clic vero sul comando del suo vassoio.
      prepara: async (page) => {
        await page.click(`${kit("colori")} .of-arr[data-c="ink"]`);
        await page.waitForSelector(`${kit("colori")} .of-pop.of-colors`);
      },
    },
  },
  /// La griglia della tabella (sezione Inserisci).
  "ufficio-tabella": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await sezione(page, "insert");
        await clic(page, `${P} [data-c="table"]`);
        await page.waitForSelector(".of-pop.of-tg");
      },
    },
    app: { scena: "documenti-griglia" },
  },
  /// Il riquadro dello zoom, con la «Carta adattata» del documento.
  "ufficio-zoom": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await clic(page, `${P} .of-zb`);
        await page.waitForSelector(".of-pop.of-zoom");
      },
    },
    app: {
      scena: SCENA,
      // Il riquadro si apre col clic vero sul comando del suo vassoio.
      prepara: async (page) => {
        await page.click(`${kit("zoom")} .of-zb`);
        await page.waitForSelector(`${kit("zoom")} .of-pop.of-zoom`);
      },
    },
  },
  /// La riga «Trova» con «Sostituisci» aperto (Ctrl+H) e un testo cercato.
  "ufficio-trova": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await scegli(page, "Gentile", true);
        await page.keyboard.press("Control+h");
        await page.keyboard.type("marzo");
        await page.waitForSelector(`${P} .of-find .of-fr2:not([hidden])`);
      },
    },
    app: { scena: SCENA },
  },
};

const V = ".of-bar";
const PEZZI_T9 = [
  // ── il vassoio ────────────────────────────────────────────────────────────
  { id: "ufficio.vassoio", vista: "ufficio-vassoio", prototipo: `${P} ${V}`, app: `${kit("normale")} ${V}`, proprieta: ["height", "padding", "gap", "background", "border", "border-radius", "box-shadow", ...ALLINEAMENTO] },
  { id: "ufficio.sinistra", vista: "ufficio-vassoio", prototipo: `${P} .of-left`, app: `${kit("normale")} .of-left`, proprieta: ["gap", "margin", ...ALLINEAMENTO] },
  { id: "ufficio.destra", vista: "ufficio-vassoio", prototipo: `${P} .of-right`, app: `${kit("normale")} .of-right`, proprieta: ["gap", "margin", ...ALLINEAMENTO] },
  { id: "ufficio.sezioni", vista: "ufficio-vassoio", prototipo: `${P} .of-tabs`, app: `${kit("normale")} .of-tabs`, proprieta: ["gap", ...ALLINEAMENTO] },
  { id: "ufficio.ombra", vista: "ufficio-vassoio", prototipo: `${P} .of-thumb`, app: `${kit("normale")} .of-thumb`, proprieta: ["height", "border-radius", "background", "box-shadow", "opacity"] },
  { id: "ufficio.sezione-scelta", vista: "ufficio-vassoio", prototipo: `${P} .of-tab[aria-selected="true"]`, app: `${kit("normale")} .of-tab[aria-selected="true"]`, proprieta: ["height", "min-width", "padding", "gap", "border-radius", "font", "color", ...ALLINEAMENTO] },
  { id: "ufficio.sezione-scelta-icona", vista: "ufficio-vassoio", prototipo: `${P} .of-tab[aria-selected="true"] > .ico`, app: `${kit("normale")} .of-tab[aria-selected="true"] > svg`, proprieta: [...DIMENSIONI, "color"] },
  { id: "ufficio.sezione", vista: "ufficio-vassoio", prototipo: `${P} .of-tab[data-sec="insert"]`, app: `${kit("normale")} .of-tab[data-sec="insert"]`, proprieta: ["height", "min-width", "padding", "border-radius", "color"] },
  { id: "ufficio.sezione-contesto-icona", vista: "ufficio-contesto", prototipo: `${P} .of-tab[data-ctx] > .ico`, app: `${kit("contesto")} .of-tab[data-ctx] > svg`, proprieta: ["color"] },
  { id: "ufficio.separatore", vista: "ufficio-vassoio", prototipo: `${P} .gsep.of-ts`, app: `${kit("normale")} .gsep.of-ts`, proprieta: [...DIMENSIONI, "margin", "background"] },
  { id: "ufficio.zona", vista: "ufficio-vassoio", prototipo: `${P} .of-zone`, app: `${kit("normale")} .of-zone`, proprieta: ["height"] },
  { id: "ufficio.gruppo", vista: "ufficio-vassoio", prototipo: `${P} .of-sec`, app: `${kit("normale")} .of-sec`, proprieta: ["height", "gap", ...ALLINEAMENTO] },
  { id: "ufficio.comando", vista: "ufficio-vassoio", prototipo: `${P} .of-b[data-c="b"]`, app: `${kit("normale")} .of-b[data-c="b"]`, proprieta: [...DIMENSIONI, "padding", "border-radius", "color", "background"] },
  { id: "ufficio.lettera", vista: "ufficio-vassoio", prototipo: `${P} .of-b[data-c="i"] > .of-gl`, app: `${kit("normale")} .of-b[data-c="i"] > .of-gl`, proprieta: ["width", "font", "font-style", "color"] },
  { id: "ufficio.comando-spento", vista: "ufficio-vassoio", prototipo: `${P} .of-b[data-c="undo"][data-off]`, app: `${kit("normale")} .of-b[data-c="undo"][data-off]`, proprieta: ["opacity", "color"] },
  { id: "ufficio.campo", vista: "ufficio-vassoio", prototipo: `${P} .of-f[data-c="style"]`, app: `${kit("normale")} .of-f[data-c="style"]`, proprieta: ["height", "padding", "gap", "border-radius", "box-shadow", "font", "color", "background"] },
  { id: "ufficio.campo-valore", vista: "ufficio-vassoio", prototipo: `${P} .of-f[data-c="style"] .of-fv`, app: `${kit("normale")} .of-f[data-c="style"] .of-fv`, proprieta: ["font", "color", "text-align"] },
  { id: "ufficio.colore", vista: "ufficio-vassoio", prototipo: `${P} .of-split > .of-b[data-c="ink"]`, app: `${kit("normale")} .of-split > .of-b[data-c="ink"]`, proprieta: ["min-width", "padding", "border-radius"] },
  { id: "ufficio.colore-barra", vista: "ufficio-vassoio", prototipo: `${P} .of-b[data-c="ink"] > .of-cbar`, app: `${kit("normale")} .of-b[data-c="ink"] > .of-cbar`, proprieta: ["height", "border-radius", "box-shadow"] },
  { id: "ufficio.colore-freccia", vista: "ufficio-vassoio", prototipo: `${P} .of-split > .of-arr[data-c="ink"]`, app: `${kit("normale")} .of-split > .of-arr[data-c="ink"]`, proprieta: [...DIMENSIONI, "padding", "border-radius"] },
  { id: "ufficio.altro", vista: "ufficio-vassoio", prototipo: `${P} .of-more`, app: `${kit("normale")} .of-more`, proprieta: [...DIMENSIONI, "padding", "border-radius", "color"] },
  { id: "ufficio.zoom-pulsante", vista: "ufficio-vassoio", prototipo: `${P} .gb.of-zb`, app: `${kit("normale")} .gb.of-zb`, proprieta: ["min-width", "padding", "font", "color"] },
  // ── stretto, a riposo, contestuale ──────────────────────────────────────────
  { id: "ufficio.stretto-sezione", vista: "ufficio-stretto", prototipo: `${P} .of-bar[data-tight] .of-tab[aria-selected="true"]`, app: `${kit("stretto")} .of-bar[data-tight] .of-tab[aria-selected="true"]`, proprieta: ["padding", "gap", "font", "color"] },
  { id: "ufficio.quieto-riga", vista: "ufficio-quieto", prototipo: `${P} .of-bar[data-quiet] > .of-say`, app: `${kit("quieto")} .of-bar[data-quiet] > .of-say`, proprieta: ["gap", "padding", "font", "color", ...ALLINEAMENTO] },
  { id: "ufficio.contesto-sezione", vista: "ufficio-contesto", prototipo: `${P} .of-tab[data-ctx][aria-selected="true"]`, app: `${kit("contesto")} .of-tab[data-ctx][aria-selected="true"]`, proprieta: ["padding", "font", "color"] },
  { id: "ufficio.comando-testo", vista: "ufficio-contesto", prototipo: `${P} .of-b.of-t[data-c="ow-inline"]`, app: `${kit("contesto")} .of-b.of-t[data-c="ow-inline"]`, proprieta: ["height", "padding", "gap", "font", "color"] },
  { id: "ufficio.comando-testo-icona", vista: "ufficio-contesto", prototipo: `${P} .of-b.of-t[data-c="ow-inline"] > .ico`, app: `${kit("contesto")} .of-b.of-t[data-c="ow-inline"] > svg`, proprieta: ["color"] },
  // ── i riquadri ─────────────────────────────────────────────────────────────
  { id: "ufficio.elenco", vista: "ufficio-elenco", prototipo: ".of-pop.of-list", app: `${kit("elenco")} .of-pop.of-list`, proprieta: ["min-width", "padding", "border-radius", "background", "box-shadow", "font", "color"] },
  { id: "ufficio.elenco-voce", vista: "ufficio-elenco", prototipo: '.of-pop.of-list .of-opt[aria-selected="false"]', app: `${kit("elenco")} .of-pop.of-list .of-opt[aria-selected="false"]`, proprieta: ["min-height", "padding", "gap", "border-radius", "background", "color"] },
  { id: "ufficio.elenco-scelta", vista: "ufficio-elenco", prototipo: '.of-pop.of-list .of-opt[aria-selected="true"]', app: `${kit("elenco")} .of-pop.of-list .of-opt[aria-selected="true"]`, proprieta: ["background", "color"] },
  { id: "ufficio.elenco-spunta", vista: "ufficio-elenco", prototipo: '.of-pop.of-list .of-opt[aria-selected="true"] .of-ock', app: `${kit("elenco")} .of-pop.of-list .of-opt[aria-selected="true"] .of-ock`, proprieta: [...DIMENSIONI, "color", "opacity"] },
  { id: "ufficio.colori", vista: "ufficio-colori", prototipo: ".of-pop.of-colors", app: `${kit("colori")} .of-pop.of-colors`, proprieta: ["width", "padding", "border-radius", "background", "box-shadow"] },
  { id: "ufficio.colori-griglia", vista: "ufficio-colori", prototipo: ".of-colors .of-swg", app: `${kit("colori")} .of-colors .of-swg`, proprieta: ["gap", "padding", "grid-template-columns"] },
  { id: "ufficio.colori-campione", vista: "ufficio-colori", prototipo: ".of-colors .of-swg > .of-sw", app: `${kit("colori")} .of-colors .of-swg > .of-sw`, proprieta: [...DIMENSIONI, "border-radius", "box-shadow"] },
  { id: "ufficio.colori-nessuno", vista: "ufficio-colori", prototipo: ".of-colors .of-cnone", app: `${kit("colori")} .of-colors .of-cnone`, proprieta: ["min-height", "padding", "gap", "border-radius", "margin"] },
  { id: "ufficio.zoom", vista: "ufficio-zoom", prototipo: ".of-pop.of-zoom", app: `${kit("zoom")} .of-pop.of-zoom`, proprieta: ["padding", "border-radius", "background", "box-shadow"] },
  { id: "ufficio.zoom-adatta", vista: "ufficio-zoom", prototipo: ".of-zoom .tog", app: `${kit("zoom")} .of-zoom .tog`, proprieta: ["min-height", "padding", "border-radius", "font", "color"] },
  { id: "ufficio.zoom-interruttore", vista: "ufficio-zoom", prototipo: ".of-zoom .tog > i", app: `${kit("zoom")} .of-zoom .tog > i`, proprieta: [...DIMENSIONI, "border-radius", "background"] },
  { id: "ufficio.trova", vista: "ufficio-trova", prototipo: `${P} .of-find`, app: `${kit("trova")} .of-find`, proprieta: ["padding", "border-radius", "background", "box-shadow", "color"] },
  { id: "ufficio.trova-riga", vista: "ufficio-trova", prototipo: `${P} .of-find .of-fr:not(.of-fr2)`, app: `${kit("trova")} .of-find .of-fr:not(.of-fr2)`, proprieta: ["height", "gap", ...ALLINEAMENTO] },
  { id: "ufficio.trova-campo", vista: "ufficio-trova", prototipo: `${P} .of-find .of-fr:not(.of-fr2) .of-fi`, app: `${kit("trova")} .of-find .of-fr:not(.of-fr2) .of-fi`, proprieta: ["height", "padding", "font", "color", "background"] },
  { id: "ufficio.trova-conto", vista: "ufficio-trova", prototipo: `${P} .of-find .of-fn`, app: `${kit("trova")} .of-find .of-fn`, proprieta: ["padding", "font", "color"] },
  { id: "ufficio.trova-sostituisci", vista: "ufficio-trova", prototipo: `${P} .of-find .of-fr2`, app: `${kit("trova")} .of-find .of-fr2`, proprieta: ["margin", "padding", "gap", "box-shadow"] },
  { id: "ufficio.trova-pulsante", vista: "ufficio-trova", prototipo: `${P} .of-find .of-fr2 .of-btn[data-f="all"]`, app: `${kit("trova")} .of-find .of-fr2 .of-btn[data-f="all"]`, proprieta: ["height", "padding", "border-radius", "font", "color", "background"] },
];

/// Lo zoom: la pelle `.pdv-z*` è quella del PDF (`skin/pdf.css`).
const PEZZI_ZOOM = [
  { id: "ufficio.zoom-figure", vista: "ufficio-zoom", prototipo: ".of-zoom .pdv-zr", app: `${kit("zoom")} .of-zoom .pdv-zr`, proprieta: ["gap", "padding", "border-radius", "background"] },
  { id: "ufficio.zoom-figura", vista: "ufficio-zoom", prototipo: '.of-zoom .pdv-zf[aria-pressed="false"]', app: `${kit("zoom")} .of-zoom .pdv-zf[aria-pressed="false"]`, proprieta: ["height", "border-radius", "color", "background"] },
  { id: "ufficio.zoom-cursore", vista: "ufficio-zoom", prototipo: ".of-zoom .pdv-zk", app: `${kit("zoom")} .of-zoom .pdv-zk`, proprieta: ["height", "margin", "padding"] },
  // Una tacca spenta: quale sia accesa dipende dallo zoom (nel simulatore quello che adatta la pagina alla larghezza, nella pagina del kit il 100 %).
  { id: "ufficio.zoom-tacca", vista: "ufficio-zoom", prototipo: ".of-zoom .pdv-zl:not([data-on])", app: `${kit("zoom")} .of-zoom .pdv-zl:not([data-on])`, proprieta: ["font", "color"] },
];

/// La griglia della tabella la monta il vassoio vero del documento, non la
/// pagina del kit: si legge sulla sua scena.
const PEZZI_TABELLA = [
  { id: "ufficio.tabella", vista: "ufficio-tabella", prototipo: ".of-pop.of-tg", app: ".of-pop.of-tg", proprieta: ["padding", "border-radius", "background", "box-shadow"] },
  { id: "ufficio.tabella-griglia", vista: "ufficio-tabella", prototipo: ".of-tg .of-tgg", app: ".of-tg .of-tgg", proprieta: ["gap", "grid-template-columns"] },
  { id: "ufficio.tabella-cella", vista: "ufficio-tabella", prototipo: ".of-tg .of-tgg > i", app: ".of-tg .of-tgg > i", proprieta: ["height", "border-radius", "box-shadow", "background"] },
  { id: "ufficio.tabella-misura", vista: "ufficio-tabella", prototipo: ".of-tg .of-tgs", app: ".of-tg .of-tgs", proprieta: ["margin", "font", "color", "text-align"] },
];

export const PEZZI = [...PEZZI_T9, ...PEZZI_TABELLA, ...PEZZI_ZOOM];

/// I moti del vassoio: il cambio di sezione (l'ombra scivola, i comandi
/// entrano di lato) e un riquadro che nasce dal suo comando (`ofPop`: la molla
/// `snap` su opacità, traslazione e scala). La forma: `editor/animazioni.mjs`.
export const ANIMAZIONI = [
  {
    id: "ufficio.cambio-sezione",
    stati: LARGHI,
    prototipo: {
      // Nel prototipo un comando che non ci sta (`fit`, `office.js`) prende
      // `hidden` ma resta visibile: `.gb` ha un `display` suo e manca la regola
      // `.of-sec > [hidden]` (c'è solo per `.of-fr`). `fit` allora li nasconde
      // tutti e `setSection` non ne anima nessuno: i campioni sarebbero fermi.
      // La regola che manca rende `fit` come il suo codice lo intende.
      prepara: async (page) => {
        await apri(page);
        await page.addStyleTag({ content: ".of-sec > [hidden] { display: none; }" });
      },
      gesto: (page) => page.evaluate((s) => document.querySelector(s).click(), `${P} .of-tab[data-sec="insert"]`),
    },
    app: {
      scena: SCENA,
      gesto: (page) => page.click(`${kit("normale")} .of-tab[data-sec="insert"]`),
    },
    elementi: [
      { id: "ombra", prototipo: `${P} .of-thumb`, app: `${kit("normale")} .of-thumb`, proprieta: ["geometria", "opacity"] },
      // Il gruppo nuovo sta fermo: entrano i suoi comandi, uno dopo l'altro
      // (`office.js` 149), saltando i separatori e quelli che non ci stanno.
      // Si misura il primo che entra.
      { id: "primo-comando", prototipo: `${P} .of-sec[data-sec="insert"] > :not(.gsep):not([hidden])`, app: `${kit("normale")} .of-sec[data-sec="insert"] > :not(.gsep):not([hidden])`, proprieta: ["geometria", "opacity"] },
    ],
  },
  {
    id: "ufficio.riquadro-apre",
    stati: LARGHI,
    prototipo: {
      prepara: (page) => apri(page),
      gesto: (page) => page.evaluate((s) => document.querySelector(s).click(), `${P} .of-arr[data-c="ink"]`),
      attende: ".of-pop.of-colors",
    },
    app: {
      scena: SCENA,
      gesto: (page) => page.click(`${kit("normale")} .of-arr[data-c="ink"]`),
      // Il riquadro nasce nel contenitore del vassoio che lo apre.
      attende: `${kit("normale")} .of-pop.of-colors`,
    },
    elementi: [{ id: "riquadro", prototipo: ".of-pop.of-colors", app: `${kit("normale")} .of-pop.of-colors`, proprieta: ["geometria", "opacity"] }],
  },
];

