// Le scene del foglio, area «riquadri-pop»: i riquadri che il vassoio apre.
// Nascono sul foglio aperto; il gesto che apre ciascun riquadro lo aggiunge
// il lavoro che lo porta (la galleria T37, la riga Trova e lo zoom T47, il
// filtro T48), insieme alle sue foto. Un pezzo di `scene/shell-foglio.mjs`.
import { openWorkbook } from "../gesti-documenti.mjs";

const aperto = (id, title, lavoro) => ({
  id,
  title: `Foglio: ${title} (il riquadro lo apre ${lavoro})`,
  query: "workbook=1&foglio=vassoio",
  prepare: openWorkbook,
});

export const SCENE = [
  aperto("foglio-galleria", "la galleria degli stili di tabella", "T37"),
  aperto("foglio-trova", "la riga Trova con una ricerca", "T47"),
  aperto("foglio-zoom", "il riquadro dello zoom", "T47"),
  aperto("foglio-filtro", "il filtro della colonna", "T48"),
];
