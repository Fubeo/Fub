// Testi localizzati del modulo delle equazioni del documento (`PLAN.md` T11).
import { catalog } from "../../../i18n/strings";

const IT = {
  save: "Applica",
  cancel: "Annulla",
  eqTitle: "Equazione",
  eqLabel: "Formula",
  eqSymbols: "Simboli",
  eqHint: "Si scrive come in LaTeX: x^2 per l'esponente, v_i per il pedice, \\frac{a}{b} per la frazione.",
  eqEmpty: "Scrivi una formula prima di applicare.",
} as const;

const EN: Record<keyof typeof IT, string> = {
  save: "Apply",
  cancel: "Cancel",
  eqTitle: "Equation",
  eqLabel: "Formula",
  eqSymbols: "Symbols",
  eqHint: "Write in LaTeX syntax: x^2 for superscript, v_i for subscript, \\frac{a}{b} for fraction.",
  eqEmpty: "Enter a formula before applying.",
};

const FORMS_CATALOG = catalog(IT, { en: EN });
export const formText = FORMS_CATALOG.t;
