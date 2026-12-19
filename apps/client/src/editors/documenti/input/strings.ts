// Testi della parte «input» del documento: gli avvisi dell'incolla e la copia per i lettori di schermo (T24).
import { catalog } from "../../../i18n/strings";

const IT = {
  pasteTooBig: "Ciò che incolli è troppo grande ({size}): Fub ne prende al più {max}.",
  pastePlain: "Il testo formattato è troppo grande ({size}): Fub lo incolla come testo semplice.",
  pictureTooBig: "L'immagine è troppo grande ({size}): Fub ne prende al più {max}.",
  pasteFailed: "Non è stato possibile incollare.",
  copyFailed: "Non è stato possibile copiare negli appunti.",
  page: "Pagina {n}",
} as const;

const EN: Record<keyof typeof IT, string> = {
  pasteTooBig: "What you paste is too large ({size}): Fub takes at most {max}.",
  pastePlain: "The formatted text is too large ({size}): Fub pastes it as plain text.",
  pictureTooBig: "The picture is too large ({size}): Fub takes at most {max}.",
  pasteFailed: "Couldn't paste.",
  copyFailed: "Couldn't copy to the clipboard.",
  page: "Page {n}",
};

const INPUT_CATALOG = catalog(IT, { en: EN });
export const inputText = INPUT_CATALOG.t;
