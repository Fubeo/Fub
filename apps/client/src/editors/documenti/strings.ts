// Testi della superficie del documento nuovo (piano dell'editor Word, T21):
// l'apertura, il documento che non si apre, la copia per i lettori di
// schermo. La pagina e le parole della banda sono quelle dell'editor di
// prima (`rich.status.*`). I testi delle parti stanno con le parti
// (`side/strings.ts`, `forms/strings.ts`).
import { catalog } from "../../i18n/strings";

const IT = {
  opening: "Apro {name}…",
  failed: "Non riesco ad aprire {name}.",
  flow: "{name}: il testo per i lettori di schermo",
  document: "documento",
  imageNotShown: "Immagine non mostrata",
} as const;

const EN: Record<keyof typeof IT, string> = {
  opening: "Opening {name}…",
  failed: "Can't open {name}.",
  flow: "{name}: the text for screen readers",
  document: "document",
  imageNotShown: "Image not shown",
};

const DOCUMENTI_CATALOG = catalog(IT, { en: EN });
export const dxText = DOCUMENTI_CATALOG.t;
