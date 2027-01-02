// Testi degli aiuti della barra della formula (Piano 7 T39).
import { catalog } from "../../i18n/strings";

const IT = {
  insertFunction: "Inserisci funzione",
  cancel: "Annulla",
  confirm: "Conferma",
  syntaxError: "La formula non si legge: controlla le parentesi, e che gli argomenti siano separati da una virgola.",
  syntaxErrorSemi: "La formula non si legge: controlla le parentesi, e che gli argomenti siano separati da un punto e virgola.",
  syntaxErrorDecimal: "La formula non si legge: fra gli argomenti di una funzione i decimali si scrivono col punto, come 1.5, e gli argomenti si separano col punto e virgola.",
} as const;

const EN: Record<keyof typeof IT, string> = {
  insertFunction: "Insert function",
  cancel: "Cancel",
  confirm: "Confirm",
  syntaxError: "The formula cannot be parsed: check parentheses and that arguments are separated by a comma.",
  syntaxErrorSemi: "The formula cannot be parsed: check parentheses and that arguments are separated by a semicolon.",
  syntaxErrorDecimal: "The formula cannot be parsed: among the arguments of a function, decimals are written with a point, such as 1.5, and arguments are separated by a semicolon.",
};

const FORMULA_AID_CATALOG = catalog(IT, { en: EN });
export const formulaAidText = FORMULA_AID_CATALOG.t;
