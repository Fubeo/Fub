/** L'anatomia del pezzo `skin/export-pagina.css`. La pagina stampata di «Esporta in PDF» come nel prototipo: il corpo del tema di stampa, i titoli, il richiamo, il compito, il segno delle voci e la tabella. */
import { S, type PartAnatomy } from "./types";

export const EXPORT_PAGINA: PartAnatomy = {
  part: "export-pagina",
  layer: "cornice",
  components: [
    { name: "export-print-page", layers: { "print-page": "contenuto", "markdown-rendered": "contenuto", callout: "contenuto", "callout-title": "contenuto", task: "contenuto", "print-mark": "contenuto" }, states: [S("rest"), S("selected")], hooks: ["export-measure", "export-page", "print-page", "markdown-rendered", "callout", "callout-title", "task", "print-mark", "base-surface"] },
  ],
};
