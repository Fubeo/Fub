// Testi localizzati del vassoio comune d'ufficio (`kit/office-bar/`, Piano 7 T9).
import { catalog } from "../../i18n/strings";

const IT = {
  sections: "Sezioni",
  more: "Altro",
  moreTip: "Altri comandi della sezione",
  moreHeld: "Altro, acceso: {name}",
  moreTipHeld: "Altri comandi della sezione, acceso: {name}",
  moreTitle: "Altri comandi",
  chooseColor: "Scegli colore",
  zoom: "Zoom",
  fitPage: "Come si adatta la pagina",
  percent: "{n} per cento",
  find: "Trova",
  replacePlaceholder: "Sostituisci con",
  prev: "Precedente",
  prevKeys: "Maiusc ↵",
  next: "Successivo",
  toggleReplace: "Sostituisci",
  replaceOne: "Sostituisci",
  replaceAll: "Tutte",
  close: "Chiudi",
  noResults: "Nessun risultato",
  countOf: "{cur} di {tot}",
} as const;

const EN: Record<keyof typeof IT, string> = {
  sections: "Sections",
  more: "More",
  moreTip: "More section commands",
  moreHeld: "More, on: {name}",
  moreTipHeld: "More section commands, on: {name}",
  moreTitle: "More commands",
  chooseColor: "Choose color",
  zoom: "Zoom",
  fitPage: "Page fit mode",
  percent: "{n} percent",
  find: "Find",
  replacePlaceholder: "Replace with",
  prev: "Previous",
  prevKeys: "Shift ↵",
  next: "Next",
  toggleReplace: "Replace",
  replaceOne: "Replace",
  replaceAll: "All",
  close: "Close",
  noResults: "No results",
  countOf: "{cur} of {tot}",
};

const OFFICE_CATALOG = catalog(IT, { en: EN });
export const officeText = OFFICE_CATALOG.t;
