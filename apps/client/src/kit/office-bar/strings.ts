// Testi localizzati del vassoio comune d'ufficio (`kit/office-bar/`, Piano 7 T9).
import { catalog } from "../../i18n/strings";

const IT = {
  sections: "Sezioni",
  more: "Altro",
  moreTip: "Altri comandi della sezione",
  moreTitle: "Altri comandi",
  chooseColor: "Scegli colore",
  zoom: "Zoom",
  fitPage: "Come si adatta la pagina",
  percent: "{n} per cento",
  findLabel: "Trova nel documento",
  findPlaceholder: "Trova…",
  replacePlaceholder: "Sostituisci con…",
  prev: "Risultato precedente",
  next: "Risultato successivo",
  toggleReplace: "Mostra o nascondi Sostituisci",
  replaceOne: "Sostituisci",
  replaceAll: "Sostituisci tutto",
  close: "Chiudi",
  noResults: "Nessun risultato",
  countOf: "{cur} di {tot}",
} as const;

const EN: Record<keyof typeof IT, string> = {
  sections: "Sections",
  more: "More",
  moreTip: "More section commands",
  moreTitle: "More commands",
  chooseColor: "Choose color",
  zoom: "Zoom",
  fitPage: "Page fit mode",
  percent: "{n} percent",
  findLabel: "Find in document",
  findPlaceholder: "Find…",
  replacePlaceholder: "Replace with…",
  prev: "Previous match",
  next: "Next match",
  toggleReplace: "Toggle Replace",
  replaceOne: "Replace",
  replaceAll: "Replace all",
  close: "Close",
  noResults: "No results",
  countOf: "{cur} of {tot}",
};

const OFFICE_CATALOG = catalog(IT, { en: EN });
export const officeText = OFFICE_CATALOG.t;
