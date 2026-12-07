// Testi del piede del foglio di calcolo (linguette, nuovo foglio, somme — Piano 7 T40).
import { catalog } from "../../i18n/strings";

const IT = {
  sheets: "Fogli",
  insertSheet: "Inserisci foglio",
  renameSheet: "Rinomina foglio",
  average: "Media",
  count: "Conteggio",
  sum: "Somma",
} as const;

const EN: Record<keyof typeof IT, string> = {
  sheets: "Sheets",
  insertSheet: "Insert sheet",
  renameSheet: "Rename sheet",
  average: "Average",
  count: "Count",
  sum: "Sum",
};

const PIEDE_CATALOG = catalog(IT, { en: EN });
export const piedeText = PIEDE_CATALOG.t;
