// Testi della miniatura del foglio nel commutatore (Piano 7 T45).
import { catalog } from "../../i18n/strings";

const IT = {
  sheetOne: "1 foglio",
  sheetOther: "{n} fogli",
} as const;

const EN: Record<keyof typeof IT, string> = {
  sheetOne: "1 sheet",
  sheetOther: "{n} sheets",
};

const THUMB_CATALOG = catalog(IT, { en: EN });
export const gridThumbText = THUMB_CATALOG.t;
