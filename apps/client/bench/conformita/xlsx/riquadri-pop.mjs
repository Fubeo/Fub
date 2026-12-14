// La mappa del foglio, area «riquadri-pop»: i riquadri che il vassoio apre.
// Le gallerie, i simboli e l'elenco delle funzioni li porta T37; la riga
// Trova, lo zoom e il pennello T47 (la pelle dello zoom, `.pdv-z*`, il piano
// del PDF); il filtro della colonna T48. Nell'app i riquadri nascono nel
// contenitore del vassoio (`ofPop`), quindi fuori dalla superficie.
import { LARGHI, X, A, apri, attende, clicCella, comando } from "./comuni.mjs";

const POP = ["padding", "border-radius", "background", "box-shadow"];

const T37 = [
  { id: "pop.galleria", vista: "xl-galleria", prototipo: ".of-pop.xl-gal", app: ".of-pop.xl-gal", proprieta: ["width", ...POP] },
  { id: "pop.galleria-titolo", vista: "xl-galleria", prototipo: ".xl-gal .xl-gh", app: ".xl-gal .xl-gh", proprieta: ["padding", "font", "color"] },
  { id: "pop.galleria-griglia", vista: "xl-galleria", prototipo: ".xl-gal .xl-gg", app: ".xl-gal .xl-gg", proprieta: ["gap", "grid-template-columns", "margin"] },
  { id: "pop.galleria-voce", vista: "xl-galleria", prototipo: ".xl-gal .xl-gi", app: ".xl-gal .xl-gi", proprieta: ["padding", "border-radius", "background", "box-shadow", "gap"] },
  { id: "pop.simboli", vista: "xl-simboli", prototipo: ".of-pop .xl-sym", app: ".of-pop .xl-sym", proprieta: ["gap", "grid-template-columns"] },
  { id: "pop.simbolo", vista: "xl-simboli", prototipo: ".xl-sym .xl-sy", app: ".xl-sym .xl-sy", proprieta: ["height", "border-radius", "font", "color"] },
  { id: "pop.funzioni", vista: "xl-funzioni", prototipo: ".of-pop.xl-fnl", app: ".of-pop.xl-fnl", proprieta: POP },
  { id: "pop.funzione", vista: "xl-funzioni", prototipo: ".xl-fnl .of-opt", app: ".xl-fnl .of-opt", proprieta: ["min-height", "padding", "border-radius", "font", "color"] },
];

const T47 = [
  { id: "pop.trova", vista: "xl-trova", prototipo: `${X} .of-find`, app: `${A} .of-find`, proprieta: ["height", "padding", "gap", "background", "box-shadow"] },
  { id: "pop.zoom-azioni", vista: "xl-zoom", prototipo: ".xl-zx", app: ".xl-zx", proprieta: ["margin", "padding", "box-shadow"] },
  { id: "pop.zoom-pulsante", vista: "xl-zoom", prototipo: ".xl-zx .of-btn", app: ".xl-zx .of-btn", proprieta: ["height", "font"] },
  // Il pennello acceso: il cursore della griglia, sullo strato che scorre del
  // simulatore e sulla `.grid-viewport` dell'app (T15).
  { id: "pop.pennello", vista: "xl-pennello", prototipo: `${X}[data-paint] .xl-scroll`, app: `${A} .grid-surface[data-paint] .grid-viewport`, proprieta: ["cursor"] },
];

/// La pelle dello zoom la porta il piano del PDF, come per il documento.
const PDF = [{ id: "pop.zoom-figure", vista: "xl-zoom", prototipo: ".of-zoom .pdv-zr", app: ".of-zoom .pdv-zr", proprieta: ["gap", "padding", "border-radius", "background"] }];

const T48 = [
  { id: "pop.filtro", vista: "xl-filtro", prototipo: ".of-pop.xl-filter", app: ".of-pop.xl-filter", proprieta: ["width", "gap", ...POP] },
  { id: "pop.filtro-valori", vista: "xl-filtro", prototipo: ".xl-filter .xl-fos", app: ".xl-filter .xl-fos", proprieta: ["max-height", "padding", "border-radius", "box-shadow"] },
  { id: "pop.filtro-tutti", vista: "xl-filtro", prototipo: ".xl-filter .xl-fo[data-all]", app: ".xl-filter .xl-fo[data-all]", proprieta: ["min-height", "padding", "gap", "border-radius", "font"] },
  { id: "pop.filtro-valore", vista: "xl-filtro", prototipo: ".xl-filter .xl-fo:not([data-all])", app: ".xl-filter .xl-fo:not([data-all])", proprieta: ["min-height", "padding", "gap", "border-radius", "font"] },
  { id: "pop.filtro-casella", vista: "xl-filtro", prototipo: ".xl-filter .xl-box", app: ".xl-filter .xl-box", proprieta: ["width", "height", "border-radius", "background", "box-shadow"] },
];

export const PEZZI = [...attende("T37", T37), ...attende("T47", T47), ...attende("piano/cornice-pdf", PDF), ...attende("T48", T48)];

/// I pulsanti del filtro nelle intestazioni sono dipinti sulla tela del
/// simulatore: non hanno un elemento da leggere, e T48 li confronta sulle
/// regole.
export const DA_COPRIRE = [
  { id: "pop.filtro-pulsante", prototipo: null, app: `${A} .grid-filter-button`, perche: "nel simulatore il pulsante del filtro è dipinto sulla tela dell'intestazione: T48 lo confronta sulle regole" },
];

export const ANIMAZIONI = attende("T37", [
  {
    id: "pop.galleria-apre",
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => { await apri(page); await clicCella(page, "C8"); },
      gesto: (page) => comando(page, "tstyle"),
      attende: ".of-pop.xl-gal",
    },
    app: {
      scena: "foglio-vassoio",
      gesto: (page) => page.click(`${A} .grid-surface .of-bar [data-c="tstyle"]`),
      attende: ".of-pop.xl-gal",
    },
    elementi: [{ id: "riquadro", prototipo: ".of-pop.xl-gal", app: ".of-pop.xl-gal", proprieta: ["geometria", "opacity"] }],
  },
]);
