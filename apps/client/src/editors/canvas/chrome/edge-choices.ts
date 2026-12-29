// Le scelte di «Fili» nell'ispettore, come scritture pure su un filo: le punte,
// il lato di ogni estremità e l'etichetta.
import { edgeEnd, type CanvasEdge, type CanvasEdgeSide } from "../model";

/** Le punte di un filo, come le sceglie «Punte». */
export type EdgeTips = "none" | "start" | "end";

/**
 * Le punte di un filo come le sceglie «Punte»; `null` se ne ha due, che la
 * scelta non dice. Senza `fromEnd` e `toEnd` il filo è come JSON Canvas lo
 * legge: nessuna punta all'inizio, una alla fine.
 */
export function tipsOf(edge: CanvasEdge): EdgeTips | null {
  const from = edgeEnd(edge, "from");
  const to = edgeEnd(edge, "to");
  if (from === to) return from === "none" ? "none" : null;
  return from === "arrow" ? "start" : "end";
}

/** Il filo con le punte `tips`, scritte per intero da tutte e due le parti. */
export function withTips(edge: CanvasEdge, tips: EdgeTips): CanvasEdge {
  return { ...edge, fromEnd: tips === "start" ? "arrow" : "none", toEnd: tips === "end" ? "arrow" : "none" };
}

/** Le scelte di «Lato»: `auto` toglie il lato dal file. */
export type SideChoice = "auto" | CanvasEdgeSide;
export const SIDE_CHOICES: readonly SideChoice[] = ["auto", "top", "right", "bottom", "left"];

/** Il filo con il lato `side` di una sua estremità; `auto` lo toglie. */
export function withSide(edge: CanvasEdge, end: "from" | "to", side: SideChoice): CanvasEdge {
  const next = { ...edge };
  const key = end === "from" ? "fromSide" : "toSide";
  if (side === "auto") delete next[key];
  else next[key] = side;
  return next;
}

/** Il filo con l'etichetta `label`; il testo vuoto la toglie. */
export function withLabel(edge: CanvasEdge, label: string): CanvasEdge {
  const next = { ...edge };
  if (label === "") delete next.label;
  else next.label = label;
  return next;
}
