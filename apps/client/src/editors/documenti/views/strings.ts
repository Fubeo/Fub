// Testi della parte «views» del documento (piano dell'editor Word, T28): gli
// adattamenti dello zoom, la Carta adattata e i suggerimenti della riga.
import { catalog } from "../../../i18n/strings";

const IT = {
  fitAuto: "Automatico",
  fitWidth: "Adatta larghezza",
  fitPage: "Pagina intera",
  adapted: "Carta adattata",
  adaptedTip: "La carta è chiara di giorno e scura di notte, come il resto di Fub. Spenta, resta bianca",
  pen: "penna",
  highlighter: "evidenziatore",
  eraser: "gomma",
  lasso: "lazo",
  backToWriting: "torna a scrivere",
  search: "cerca",
  wheelZoom: "+ rotella ingrandisce",
  backToText: "torna al testo",
};

const EN: Record<keyof typeof IT, string> = {
  fitAuto: "Automatic",
  fitWidth: "Fit width",
  fitPage: "Whole page",
  adapted: "Adapted paper",
  adaptedTip: "The paper is light by day and dark by night, like the rest of Fub. Off, it stays white",
  pen: "pen",
  highlighter: "highlighter",
  eraser: "eraser",
  lasso: "lasso",
  backToWriting: "back to writing",
  search: "search",
  wheelZoom: "+ wheel zooms",
  backToText: "back to the text",
};

const DOC_VIEWS_CATALOG = catalog(IT, { en: EN });
export const docViewsText = DOC_VIEWS_CATALOG.t;
