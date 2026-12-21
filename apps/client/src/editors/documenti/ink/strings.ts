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
  marksFailed: "Il comando sui segni presi non è riuscito.",
  cantMove: "Questi segni stanno nella riga del testo: si spostano solo quelli liberi sulla pagina.",
  cantColor: "Fra i segni presi nessuno ha un colore da cambiare.",
  square: "un quadrato",
  circle: "un cerchio",
  autoFailed: "Forma automatica non si è potuta cambiare.",
  autoOn: "Forma automatica: un segno che somiglia a una forma la diventa appena alzi la penna.",
  autoOff: "Forma automatica spenta: i segni restano come li scrivi.",
};

const EN: Record<keyof typeof IT, string> = {
  toolbar: "Handwriting",
  eraser: "Eraser: removes whole strokes",
  shownAgain: "The ink is visible again: the new stroke shows with the others.",
  hidden: "The ink is hidden. It stays in the document: press «Hide» again to see it.",
  visible: "The ink is visible again.",
  pageFull: "This stroke doesn't fit: a page holds at most 2000 handwritten strokes.",
  failed: "The stroke wasn't written into the document.",
  marksFailed: "The command on the selected marks didn't work.",
  cantMove: "These marks sit in the line of text: only the ones free on the page move.",
  cantColor: "None of the selected marks has a colour to change.",
  square: "a square",
  circle: "a circle",
  autoFailed: "Auto shape couldn't be changed.",
  autoOn: "Auto shape: a stroke that looks like a shape becomes it as soon as you lift the pen.",
  autoOff: "Auto shape is off: strokes stay as you write them.",
};

const DOC_INK_CATALOG = catalog(IT, { en: EN });
export const docInkText = DOC_INK_CATALOG.t;
