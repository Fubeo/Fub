// I campi di stile di un elemento di Excalidraw: come si chiamano nel file, e su
// quali tipi valgono.
import { EXV_BOX } from "./exv-geom";
import type { ExvStyleState } from "./exv-host";

export const STYLE_FIELDS: ReadonlyArray<[keyof ExvStyleState, string]> = [
  ["stroke", "strokeColor"],
  ["bg", "backgroundColor"],
  ["fill", "fillStyle"],
  ["strokeWidth", "strokeWidth"],
  ["strokeStyle", "strokeStyle"],
  ["roughness", "roughness"],
  ["opacity", "opacity"],
  ["fontSize", "fontSize"],
  ["fontFamily", "fontFamily"],
  ["align", "textAlign"],
  ["startArrowhead", "startArrowhead"],
  ["endArrowhead", "endArrowhead"],
];

/** Quali campi di stile valgono per un tipo di elemento (`exvFits`). */
export function fitsStyle(type: string, field: string): boolean {
  const box = EXV_BOX.has(type);
  const lin = type === "arrow" || type === "line";
  if (field === "strokeColor" || field === "opacity") return true;
  if (field === "backgroundColor" || field === "fillStyle") return box || type === "line";
  if (field === "strokeWidth" || field === "strokeStyle" || field === "roughness") return box || lin || (field === "strokeWidth" && type === "freedraw");
  if (field === "startArrowhead" || field === "endArrowhead") return type === "arrow";
  if (field === "fontSize" || field === "fontFamily" || field === "textAlign") return type === "text";
  return false;
}
