// La mappa dell'editor: i pezzi della cornice e dei pannelli.
// Un pezzo di `bench/conformita/mappa-editor.mjs`, che lo monta.
import { BASE } from "../confronto.mjs";
import { ALLINEAMENTO, DIMENSIONI, LARGHI } from "./comuni.mjs";

export const PEZZI_CORNICE_PANNELLI = [
  // I pezzi `cornice.*`, `banda.*` e `suggerimenti.*` sono passati a
  // `mappa-cornice-finestra.mjs` (T7) e `mappa-cornice-stato.mjs` (T11).

  // ── la barra di formato (T11) ───────────────────────────────────────────
  // Aggiunti dal controllo del 2026-11-21; dal margine nuovo (2026-12) le
  // schede sono `#mtabs .mtab` in tutti e due.
  {
    id: "barra.superficie",
    vista: "barra-formato",
    prototipo: ".fbar",
    app: ".pane.focus .format-bar",
    proprieta: [...BASE, "height", ...ALLINEAMENTO],
  },
  {
    id: "barra.pulsante",
    vista: "barra-formato",
    prototipo: ".fb:not(.lbl):not(.ins)",
    app: ".pane.focus .format-bar-button",
    proprieta: [...BASE, "height", "min-width", ...ALLINEAMENTO],
  },
  {
    id: "barra.stile",
    vista: "barra-formato",
    prototipo: "#fb-style",
    app: ".pane.focus .format-bar-style",
    proprieta: [...BASE, "height", ...ALLINEAMENTO],
  },
  {
    id: "barra.freccia",
    vista: "barra-formato",
    prototipo: "#fb-style .car",
    app: ".pane.focus .format-bar-style .format-bar-caret",
    proprieta: ["color", ...DIMENSIONI],
  },
  {
    id: "barra.inserisci",
    vista: "barra-formato",
    prototipo: ".fb.ins",
    app: ".pane.focus .format-bar-insert",
    proprieta: [...BASE, "height", ...ALLINEAMENTO],
  },
  {
    id: "barra.separatore",
    vista: "barra-formato",
    prototipo: ".fg + .fg::before",
    app: ".pane.focus .format-bar-follow.kit-bar > .kit-bar-group + .kit-bar-group::before",
    proprieta: [...DIMENSIONI, "margin", "background-color"],
  },

  // ── l'ispettore (T19) ───────────────────────────────────────────────────
  // Aggiunti dal controllo del 2026-11-21.
  {
    id: "ispettore.superficie",
    vista: "ispettore",
    prototipo: ".insp",
    app: "#right-pane",
    proprieta: ["width", "padding", "background-color"],
  },
  {
    id: "ispettore.schede",
    vista: "ispettore",
    prototipo: "#mtabs",
    app: "#mtabs",
    proprieta: [...BASE, "height"],
  },
  {
    id: "ispettore.scheda-scelta",
    vista: "ispettore",
    prototipo: '#mtabs .mtab[aria-selected="true"]',
    app: '#mtabs .mtab[aria-selected="true"]',
    proprieta: [...BASE, "height"],
  },
  {
    id: "ispettore.scheda",
    vista: "ispettore",
    prototipo: '#mtabs .mtab[aria-selected="false"]',
    app: '#mtabs .mtab[aria-selected="false"]',
    proprieta: [...BASE, "height"],
  },

  // ── la Sorgente (T5) ────────────────────────────────────────────────────
  // Aggiunta dal controllo del 2026-11-21: il carattere del file.
  {
    id: "sorgente.testo",
    vista: "sorgente",
    contesto: "documento",
    prototipo: ".src",
    app: ".pane.focus .cm-content",
    proprieta: ["font", "color", "white-space"],
  },
  {
    id: "proprieta.elenco",
    vista: "proprieta",
    contesto: "documento",
    prototipo: ".props",
    app: ".cm-fub-page-props",
    proprieta: ["display", "row-gap", "margin", "font"],
  },
  {
    id: "proprieta.chiave",
    vista: "proprieta",
    contesto: "documento",
    prototipo: ".pk",
    app: ".cm-fub-page-prop-key",
    proprieta: [...BASE, "height", ...ALLINEAMENTO],
  },
  {
    id: "proprieta.valore",
    vista: "proprieta",
    contesto: "documento",
    prototipo: ".pv",
    app: ".cm-fub-page-prop-value",
    proprieta: [...BASE, "min-height", ...ALLINEAMENTO],
  },
  {
    id: "proprieta.persona",
    vista: "proprieta",
    contesto: "documento",
    prototipo: ".person",
    app: ".cm-fub-prop-person",
    proprieta: [...BASE, "height"],
  },
  {
    id: "opzioni.stato",
    vista: "opzioni",
    contesto: "documento",
    prototipo: ".props .opt.st",
    app: '.cm-fub-page-prop[data-key="stato"] .cm-fub-prop-opt',
    proprieta: [...BASE, "height", ...ALLINEAMENTO],
  },
  {
    id: "proprieta.altre",
    vista: "proprieta",
    contesto: "documento",
    prototipo: ".props .more",
    app: ".cm-fub-page-props-more",
    proprieta: [...BASE, "height", ...ALLINEAMENTO],
  },
  // ── il calendario della Base (T17) ──────────────────────────────────────
  // Il prototipo mostra novembre 2026 (oggi il 9), l'app agosto 2026 (oggi il
  // 19): i giorni si scelgono per colonna, un martedì dai due lati, perché
  // l'ultima colonna non ha il filo a destra.
  {
    id: "calendario.griglia",
    vista: "calendario",
    prototipo: ".cal",
    app: ".base-cal-grid",
    proprieta: [...BASE, "display", "min-width"],
  },
  {
    id: "calendario.nome-giorno",
    vista: "calendario",
    prototipo: ".cal > .dow",
    app: ".base-cal-dow",
    proprieta: [...BASE, "letter-spacing", "text-transform"],
  },
  {
    id: "calendario.giorno",
    vista: "calendario",
    prototipo: '.cal > div[data-day="2026-11-03"]',
    app: '.base-cal-day[data-day="2026-08-04"]',
    proprieta: [...BASE, "min-height"],
  },
  {
    id: "calendario.fuori",
    vista: "calendario",
    prototipo: ".cal > .out",
    app: '.base-cal-day[data-out="true"]',
    proprieta: [...BASE, "min-height"],
  },
  {
    id: "calendario.numero",
    vista: "calendario",
    prototipo: '.cal > div[data-day="2026-11-03"] .d',
    app: '.base-cal-day[data-day="2026-08-04"] .base-cal-num',
    proprieta: [...BASE, "min-width", "height", "display"],
  },
  {
    id: "calendario.oggi",
    vista: "calendario",
    prototipo: ".cal > .today .d",
    app: '.base-cal-day[data-today="true"] .base-cal-num',
    proprieta: [...BASE, "min-width", "height"],
  },
  {
    id: "calendario.nota",
    vista: "calendario",
    prototipo: ".cal .ev.k-green",
    app: ".base-cal-event",
    proprieta: [...BASE, "display", "white-space", "text-overflow"],
  },

  // ── la linea del tempo della Base (T34) ─────────────────────────────────
  // Il prototipo mostra otto settimane da metà ottobre a dicembre in quattro
  // colonne, l'app otto settimane in otto: il fondo della traccia (le righe
  // delle colonne) non si confronta, i pezzi sì.
  {
    id: "tempo.griglia",
    vista: "tempo",
    prototipo: ".tl",
    app: ".base-tl",
    proprieta: [...BASE, "min-width"],
  },
  {
    id: "tempo.scala",
    vista: "tempo",
    prototipo: ".tl-a",
    app: ".base-tl-axis",
    proprieta: [...BASE, "height", ...ALLINEAMENTO],
  },
  {
    id: "tempo.oggi",
    vista: "tempo",
    prototipo: ".tl-s .now",
    app: ".base-tl-now",
    proprieta: [...BASE, "white-space"],
  },
  {
    id: "tempo.riga",
    vista: "tempo",
    prototipo: ".tl-r",
    app: ".base-tl-row",
    proprieta: [...BASE, "height", ...ALLINEAMENTO],
  },
  {
    id: "tempo.nome",
    vista: "tempo",
    prototipo: ".tl-r > span",
    app: ".base-tl-name",
    proprieta: [...BASE, "white-space", "text-overflow"],
  },
  {
    id: "tempo.barra",
    vista: "tempo",
    prototipo: ".tl-b.k-green",
    app: '.base-tl-bar:not([data-inverted="true"]):not([data-clip-start="true"]):not([data-clip-end="true"])',
    proprieta: [...BASE, "height", "top", "white-space"],
  },

];
