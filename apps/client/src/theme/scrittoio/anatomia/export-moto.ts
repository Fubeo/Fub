/** L'anatomia del pezzo `skin/export-moto.css`. Il moto dello spazio «Esporta in PDF» come nel prototipo: il colore dei fogli che sfuma, il foglio spento fuori dalle pagine da esportare, la sezione e la tavolozza che scendono aprendosi, la sezione che lampeggia quando la chiama una pagina. */
import { S, type PartAnatomy } from "./types";

export const EXPORT_MOTO: PartAnatomy = {
  part: "export-moto",
  layer: "cornice",
  components: [
    { name: "export-motion", layers: { "markdown-rendered": "contenuto" }, states: [S("rest"), S("selected")], hooks: ["export-slot", "export-page", "is-out", "export-section-body", "export-palette", "export-section", "is-flash", "markdown-rendered"] },
  ],
};
