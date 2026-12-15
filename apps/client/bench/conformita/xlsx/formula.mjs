// La mappa del foglio, area «formula» (T39): la barra della formula e ciò che
// compare mentre si scrive una formula. La barra la griglia la ha già: le
// classi del simulatore si traducono negli hook di oggi (T15: `.xl-fx` →
// `.grid-formula-bar`, `.xl-name` → `.grid-cell-name`, `.xl-fxw` e `.xl-fin`
// → `.grid-formula-editor`, `.xl-r0`…`.xl-r5` → `.cm-formula-ref-1`…`-6`).
// I pulsanti, la firma, l'aiuto, l'errore e il completamento sono le classi
// nuove di T15.
import { A, DIMENSIONI, X, attende } from "./comuni.mjs";

const F = `${A} .grid-formula-bar`;

export const PEZZI = attende("T39", [
  { id: "formula.barra", vista: "xl-aperto", prototipo: `${X} .xl-fx`, app: F, proprieta: ["height", "padding", "gap", "box-shadow", "display", "align-items"] },
  { id: "formula.nome", vista: "xl-aperto", prototipo: `${X} .xl-name`, app: `${F} .grid-cell-name`, proprieta: ["width", "height", "padding", "border-radius", "font", "color", "background"] },
  { id: "formula.campo", vista: "xl-aperto", prototipo: `${X} .xl-fxw`, app: `${F} .grid-formula-editor`, proprieta: ["height", "margin", "border-radius", "box-shadow"] },
  { id: "formula.testo", vista: "xl-aperto", prototipo: `${X} .xl-fin`, app: `${F} .grid-formula-editor .cm-content`, proprieta: ["font", "color", "padding"] },
  { id: "formula.pulsante", vista: "xl-aperto", prototipo: `${X} .xl-fx .xl-fxb`, app: `${F} .xl-fxb`, proprieta: ["height", "min-width", "padding", "border-radius", "color"] },
  { id: "formula.pulsante-icona", vista: "xl-aperto", prototipo: `${X} .xl-fx .xl-fxb .ico`, app: `${F} .xl-fxb svg`, proprieta: [...DIMENSIONI, "color"] },
  { id: "formula.firma", vista: "xl-formula", prototipo: `${X} .xl-hint .xl-sig`, app: `${A} .xl-hint .xl-sig`, proprieta: ["padding", "gap"] },
  { id: "formula.firma-testo", vista: "xl-formula", prototipo: `${X} .xl-sig code`, app: `${A} .xl-sig code`, proprieta: ["font", "color"] },
  { id: "formula.aiuto", vista: "xl-formula", prototipo: `${X} .xl-hint`, app: `${A} .xl-hint`, proprieta: ["min-width", "padding", "border-radius", "background", "box-shadow"] },
  // Il primo riferimento della formula: nel simulatore lo colora lo specchio
  // sotto il campo della cella, nell'app CodeMirror.
  { id: "formula.riferimento", vista: "xl-formula", prototipo: `${X} .xl-ed .xl-r0`, app: `${A} .grid-cell-editor .cm-formula-ref-1`, proprieta: ["color"] },
  { id: "formula.completa", vista: "xl-completa", prototipo: `${X} .xl-ac`, app: `${A} .xl-ac`, proprieta: ["display", "flex-direction"] },
  { id: "formula.completa-voce", vista: "xl-completa", prototipo: `${X} .xl-aco[aria-selected="true"]`, app: `${A} .xl-aco[aria-selected="true"]`, proprieta: ["min-height", "padding", "gap", "border-radius", "background"] },
  { id: "formula.errore", vista: "xl-errore", prototipo: `${X} .xl-err`, app: `${A} .xl-err`, proprieta: ["padding", "max-width", "font", "color"] },
]);

/// Lo specchio colorato della formula (`.xl-mir`, `[data-f]`): T15 non lo
/// copia, perché CodeMirror colora già i riferimenti nel campo stesso.
export const DA_COPRIRE = [
  { id: "formula.specchio", prototipo: `${X} .xl-mir`, app: null, perche: "lo specchio colorato sotto il campo: l'app colora i riferimenti con CodeMirror nel campo stesso (T15)", escluso: "deciso in T15" },
];

export const ANIMAZIONI = [];
