// Testi della superficie del documento nuovo (piano dell'editor Word, T21):
// l'apertura, il documento che non si apre, la copia per i lettori di
// schermo, ciò che la sessione del pacchetto dice nella banda. La pagina e le parole della banda sono quelle dell'editor di
// prima (`rich.status.*`). I testi delle parti stanno con le parti
// (`side/strings.ts`).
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
  cellsLost: "Le celle scelte sono cambiate: sceglile di nuovo. Il documento è rimasto com'era.",
  reopenedTyping: "Il documento si è riaperto mentre scrivevi: le ultime lettere non ci sono.",
  storyLost: "Il testo in cui scrivevi non c'è più: il cursore è lì vicino. Il documento è rimasto com'era.",
  choiceLost: "Ciò che hai scelto si è spostato mentre scrivevi: sceglilo di nuovo.",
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
  cellsLost: "The selected cells have changed: select them again. The document is as it was.",
  reopenedTyping: "The document reopened while you were typing: the last letters are not in it.",
  storyLost: "The text you were writing in is gone: the caret is close by. The document is as it was.",
  choiceLost: "What you selected moved while you were typing: select it again.",
};

const DOCUMENTI_CATALOG = catalog(IT, { en: EN });
export const dxText = DOCUMENTI_CATALOG.t;
