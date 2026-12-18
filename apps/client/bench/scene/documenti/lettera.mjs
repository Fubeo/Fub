// Le scene di base dei documenti (piano `piano/cornice-office`, T21c): la
// lettera d'esempio del banco (`?documento=lettera`, il finto di T20)
// nell'editor nuovo, dietro la sua bandiera di sviluppo
// (`?documenti=wordcraft`), larga e nella finestra minima del computer. La
// mappa `conformita/documenti/pagina.mjs` confronta la carta su
// `documenti-lettera`. Un pezzo di `scene/shell-documenti.mjs`.
import { openWordDocument } from "../gesti-documenti.mjs";

/// La lettera del banco con l'editor nuovo acceso.
export const LETTERA = "documento=lettera&documenti=wordcraft";

export const SCENE = [
  {
    id: "documenti-lettera",
    title: "Documenti: la lettera impaginata nell'editor nuovo, le pagine dipinte",
    query: LETTERA,
    prepare: (page) => openWordDocument(page),
  },
  {
    id: "documenti-lettera-stretta",
    title: "Documenti: la lettera nella finestra minima, 800 px, l'albero in un cassetto",
    query: LETTERA,
    viewport: { width: 800, height: 800 },
    prepare: (page) => openWordDocument(page),
  },
];
