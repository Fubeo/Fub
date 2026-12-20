// Le scene dei modi e della carta dei documenti (piano dell'editor Word,
// T28): la lettera in Scrittura e in Lettura, e la lettera con la carta
// adattata (di notte veste il tema). La mappa `conformita/documenti/viste.mjs`
// confronta la carta su `documenti-scrittura` e `documenti-lettura`. Un pezzo
// di `scene/shell-documenti.mjs`.
//
// Il riquadro dello zoom aperto (`documenti-zoom` nel piano) non ha ancora la
// sua scena: lo apre il pulsante del vassoio, che porta T27.
import { openWordDocument } from "../gesti-documenti.mjs";
import { chooseMode } from "../gesti-scrittura.mjs";
import { LETTERA } from "./lettera.mjs";

export const SCENE = [
  {
    id: "documenti-scrittura",
    title: "Documenti: la lettera in Scrittura, la colonna del testo senza la cornice delle pagine",
    query: LETTERA,
    prepare: async (page) => {
      await openWordDocument(page);
      await chooseMode(page, "writing", "Scrittura");
    },
  },
  {
    id: "documenti-lettura",
    title: "Documenti: la lettera in Lettura, senza cursore né segni a lato",
    query: LETTERA,
    prepare: async (page) => {
      await openWordDocument(page);
      await chooseMode(page, "reading", "Lettura");
    },
  },
  {
    id: "documenti-notte",
    title: "Documenti: la lettera sulla carta adattata, scura col tema scuro",
    query: `${LETTERA}&carta=adattata`,
    prepare: (page) => openWordDocument(page),
  },
];
