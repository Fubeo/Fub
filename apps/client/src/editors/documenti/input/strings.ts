// Testi della parte «input» del documento: gli avvisi dell'incolla e la copia per i lettori di schermo (T24).
import { catalog } from "../../../i18n/strings";

const IT = {
  pasteTooBig: "Ciò che incolli è troppo grande ({size}): Fub ne prende al più {max}.",
  pastePlain: "Il testo formattato è troppo grande ({size}): Fub lo incolla come testo semplice.",
  pictureTooBig: "L'immagine è troppo grande ({size}): Fub ne prende al più {max}.",
  pasteFailed: "Non è stato possibile incollare.",
  copyFailed: "Non è stato possibile copiare negli appunti.",
  cutFailed: "Non è stato possibile tagliare: ciò che hai scelto resta nel documento.",
  page: "Pagina {n}",
  noteBorn: "La nota «{name}» non c'era: è nata accanto, vuota.",
  linkFailed: "Il link non si apre: la destinazione non c'è.",
  linkRefused: "Fub non apre questo indirizzo: {url}",
} as const;

const EN: Record<keyof typeof IT, string> = {
  pasteTooBig: "What you paste is too large ({size}): Fub takes at most {max}.",
  pastePlain: "The formatted text is too large ({size}): Fub pastes it as plain text.",
  pictureTooBig: "The picture is too large ({size}): Fub takes at most {max}.",
  pasteFailed: "Couldn't paste.",
  copyFailed: "Couldn't copy to the clipboard.",
  cutFailed: "Couldn't cut: what you selected stays in the document.",
  page: "Page {n}",
  noteBorn: "The note “{name}” didn't exist: it was created beside this one, empty.",
  linkFailed: "The link can't be opened: its target isn't there.",
  linkRefused: "Fub doesn't open this address: {url}",
};

const INPUT_CATALOG = catalog(IT, { en: EN });
export const inputText = INPUT_CATALOG.t;
