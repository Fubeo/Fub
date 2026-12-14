// Le scene del foglio, area «modi» (T42): la Visualizzazione, col vassoio a
// riposo e la formula smorzata. Nasce sul foglio aperto: il passaggio al
// modo lo aggiunge T42, che porta `data-mode` sulla superficie. Un pezzo di
// `scene/shell-foglio.mjs`.
import { openWorkbook } from "../gesti-documenti.mjs";

export const SCENE = [
  {
    id: "foglio-visualizzazione",
    title: "Foglio: la Visualizzazione (il modo lo sceglie T42)",
    query: "workbook=1&foglio=vassoio",
    prepare: openWorkbook,
  },
];
