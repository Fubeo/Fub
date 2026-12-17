// Testi della superficie del documento nuovo (piano dell'editor Word, T21):
// l'apertura, il documento che non si apre, la copia per i lettori di
// schermo e la pagina nella banda di stato. I testi delle parti stanno con le
// parti (`side/strings.ts`, `forms/strings.ts`).
import { catalog } from "../../i18n/strings";

const IT = {
  opening: "Apro {name}…",
  failed: "Non riesco ad aprire {name}.",
  flow: "{name}: il testo per i lettori di schermo",
  document: "documento",
  page: "Pagina {at} di {total}",
  pageHint: "La pagina che stai leggendo, e quante ne ha il documento",
  imageNotShown: "Immagine non mostrata",
} as const;

const EN: Record<keyof typeof IT, string> = {
  opening: "Opening {name}…",
  failed: "Can't open {name}.",
  flow: "{name}: the text for screen readers",
  document: "document",
  page: "Page {at} of {total}",
  pageHint: "The page you are reading, and how many the document has",
  imageNotShown: "Image not shown",
};

const DOCUMENTI_CATALOG = catalog(IT, { en: EN });
export const dxText = DOCUMENTI_CATALOG.t;
