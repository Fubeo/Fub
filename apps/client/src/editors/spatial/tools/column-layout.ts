// Quali strumenti stanno nella colonna, e in che ordine: quelli di serie o
// quelli scelti. È un modulo a sé perché lo legge anche il campo delle
// Impostazioni (`toolbar-field.ts`), che non carica l'editor.

import type { ToolId, ToolProfile, ToolSpec } from "./registry";

/// Quante caselle la colonna salvata può mostrare: il resto va nel cassetto.
export const CASELLE_SALVATE_MAX = 15;

/// Le caselle, per gruppo: ogni casella elenca i suoi strumenti, il primo è
/// quello che mostra finché non se ne sceglie un altro.
type Layout = readonly (readonly (readonly ToolId[])[])[];

const VECTOR: Layout = [
  [["select"], ["hand", "zoom"], ["eyedropper"]],
  [["pen", "highlighter"], ["eraser"]],
  [["rect", "roundedRect", "ellipse", "polygon", "star", "line", "arrow"], ["text"]],
];

const PDF: Layout = [
  [["select"], ["hand", "zoom"]],
  [["pen", "highlighter"], ["eraser"], ["note"]],
  [["rect", "ellipse", "line", "arrow"], ["cover"]],
];

/// Le caselle della colonna per gli strumenti `offered` del profilo: quelli
/// non offerti escono, una casella vuota non c'è, uno strumento offerto che
/// la forma non nomina va in fondo al suo gruppo, da solo. Con `toolbar`, la
/// colonna scelta, e la Selezione in cima se non c'è: senza, non si sceglie
/// più niente.
export function railLayout(offered: readonly ToolSpec[], profile: ToolProfile, toolbar: readonly ToolId[] = []): ToolId[][][] {
  // Uno strumento che la colonna salvata non conosce si salta; quelle oltre
  // `CASELLE_SALVATE_MAX` stanno nel cassetto, con tutti gli altri.
  const chosen = [...new Set(toolbar)].filter((id) => offered.some((spec) => spec.id === id));
  if (chosen.length > 0) {
    const scelti: ToolId[] = chosen.includes("select") ? chosen : ["select", ...chosen];
    return chosenLayout(offered, scelti.slice(0, CASELLE_SALVATE_MAX));
  }
  const layout = profile === "pdf" ? PDF : VECTOR;
  const ids = new Set(offered.map((spec) => spec.id));
  const placed = new Set(layout.flat(2));
  const groups = layout.map((group) => group.map((slot) => slot.filter((id) => ids.has(id))).filter((slot) => slot.length > 0));
  const order: Record<string, number> = { pick: 0, ink: 1, shape: 2, text: 2 };
  for (const spec of offered) {
    if (placed.has(spec.id)) continue;
    groups[Math.min(order[spec.group] ?? 0, groups.length - 1)]!.push([spec.id]);
  }
  return groups;
}

/// La colonna scelta in «Personalizza la barra…»: gli strumenti `chosen`
/// nel loro ordine, ognuno nella sua casella, con un filo dove cambia la
/// famiglia (scegliere, scrivere a mano, forme e testo).
function chosenLayout(offered: readonly ToolSpec[], chosen: readonly ToolId[]): ToolId[][][] {
  const family = (id: ToolId): number => {
    const group = offered.find((spec) => spec.id === id)!.group;
    return group === "pick" ? 0 : group === "ink" ? 1 : 2;
  };
  const groups: ToolId[][][] = [];
  let last = -1;
  for (const id of chosen) {
    if (family(id) !== last || groups.length === 0) groups.push([]);
    last = family(id);
    groups[groups.length - 1]!.push([id]);
  }
  return groups;
}
