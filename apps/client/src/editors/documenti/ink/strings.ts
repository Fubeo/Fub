// Testi della parte «ink» del documento (piano dell'editor Word, T30): quelli
// dell'astuccio che sono solo del documento (gli altri vengono da
// `ui/astuccio-testi.ts`, comuni a PDF, disegni e lavagna) e gli avvisi.
import { catalog } from "../../../i18n/strings";

const IT = {
  toolbar: "Scrivere a mano",
  eraser: "Gomma: toglie tratti interi",
  shownAgain: "L'inchiostro è di nuovo visibile: il segno nuovo si vede con gli altri.",
  hidden: "L'inchiostro è nascosto. Resta nel documento: premi di nuovo «Nascondi» per rivederlo.",
  visible: "L'inchiostro è di nuovo visibile.",
  pageFull: "Questo segno non entra: una pagina tiene al più 2000 tratti a mano.",
  failed: "Il segno non si è scritto nel documento.",
};

const EN: Record<keyof typeof IT, string> = {
  toolbar: "Handwriting",
  eraser: "Eraser: removes whole strokes",
  shownAgain: "The ink is visible again: the new stroke shows with the others.",
  hidden: "The ink is hidden. It stays in the document: press «Hide» again to see it.",
  visible: "The ink is visible again.",
  pageFull: "This stroke doesn't fit: a page holds at most 2000 handwritten strokes.",
  failed: "The stroke wasn't written into the document.",
};

const DOC_INK_CATALOG = catalog(IT, { en: EN });
export const docInkText = DOC_INK_CATALOG.t;
