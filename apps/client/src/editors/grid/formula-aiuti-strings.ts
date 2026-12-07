// Testi degli aiuti della barra della formula (Piano 7 T39).
import { catalog } from "../../i18n/strings";

const IT = {
  insertFunction: "Inserisci funzione",
  cancel: "Annulla",
  confirm: "Conferma",
  syntaxError: "La formula non si legge: controlla le parentesi, e che gli argomenti siano separati da una virgola.",
  syntaxErrorSemi: "La formula non si legge: controlla le parentesi, e che gli argomenti siano separati da un punto e virgola.",
} as const;

const EN: Record<keyof typeof IT, string> = {
  insertFunction: "Insert function",
  cancel: "Cancel",
  confirm: "Confirm",
  syntaxError: "The formula cannot be parsed: check parentheses and that arguments are separated by a comma.",
  syntaxErrorSemi: "The formula cannot be parsed: check parentheses and that arguments are separated by a semicolon.",
};

const FORMULA_AID_CATALOG = catalog(IT, { en: EN });
export const formulaAidText = FORMULA_AID_CATALOG.t;
