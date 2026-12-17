// Testi della superficie del documento nuovo (piano dell'editor Word, T21):
// l'apertura, il documento che non si apre, la copia per i lettori di
// schermo, ciò che la sessione del pacchetto dice nella banda. La pagina e le parole della banda sono quelle dell'editor di
// prima (`rich.status.*`). I testi delle parti stanno con le parti
// (`side/strings.ts`, `forms/strings.ts`).
import { catalog } from "../../i18n/strings";

const IT = {
  opening: "Apro {name}…",
  failed: "Non riesco ad aprire {name}.",
  flow: "{name}: il testo per i lettori di schermo",
  document: "documento",
  imageNotShown: "Immagine non mostrata",
  recovered: "Modifiche non salvate ritrovate",
  crashed: "Riaperto dopo un guasto del motore",
  draftKept: "Una bozza di una versione precedente è da parte",
} as const;

const EN: Record<keyof typeof IT, string> = {
  opening: "Opening {name}…",
  failed: "Can't open {name}.",
  flow: "{name}: the text for screen readers",
  document: "document",
  imageNotShown: "Image not shown",
  recovered: "Unsaved changes recovered",
  crashed: "Reopened after an engine failure",
  draftKept: "A draft of an earlier version is kept aside",
};

const DOCUMENTI_CATALOG = catalog(IT, { en: EN });
export const dxText = DOCUMENTI_CATALOG.t;
