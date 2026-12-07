// Regola pura delle caselle dell'astuccio nei due spazi e dei fissati (Piano 8 T9,
// fedele a `SVZ_SS`, `svzSlots`, `svzPinClick` di `PLAN-ui/sorgenti/svg-v27.js`). Nessun DOM.

import { PINNED_MAX, type PinnedToolsPrefs } from "../../../preferences";
import type { ToolSpec, Workspace } from "../../registry";

export interface DockSlotSpec {
  readonly slot: string;
  readonly labelKey?: string;
  readonly tools: readonly string[];
}

export type DockEntry = DockSlotSpec | "|";

/// Le caselle del Semplice nel prototipo (`SVZ_SS`, `svg-v27.js` 62–66).
export const SIMPLE_DOCK_SLOTS: readonly DockEntry[] = [
  { slot: "select", tools: ["select"] },
  { slot: "hand", tools: ["hand"] },
  "|",
  { slot: "shape", labelKey: "draw.cornice.dock.shapes", tools: ["rect", "roundedRect", "ellipse", "polygon", "star"] },
  { slot: "line", labelKey: "draw.cornice.dock.lines", tools: ["line", "arrow"] },
  { slot: "pen", labelKey: "draw.cornice.dock.pens", tools: ["pen", "highlighter"] },
  { slot: "eraser", tools: ["eraser"] },
  { slot: "text", tools: ["text"] },
  { slot: "drop", tools: ["eyedropper"] },
];

export interface ResolvedDockSlot {
  readonly slot: string;
  readonly activeId: string;
  readonly tools: readonly string[];
  readonly labelKey?: string;
}

export interface DockLayoutResult {
  readonly entries: readonly (ResolvedDockSlot | "|")[];
  readonly pinned: readonly string[];
}

/// Risolve le caselle dell'astuccio dagli strumenti offerti, dallo spazio, dall'ultimo
/// strumento scelto per casella (`currentBySlot`) e dai fissati salvati.
/// Un fissato che lo spazio non offre più viene nascosto ma non perso nelle preferenze.
export function resolveDockSlots(opts: {
  readonly workspace: Workspace;
  readonly offered: readonly ToolSpec[];
  readonly fullSlots?: readonly DockEntry[];
  readonly currentBySlot?: Readonly<Record<string, string>>;
  readonly pinned: PinnedToolsPrefs;
  readonly engineReady?: boolean;
}): DockLayoutResult {
  const offeredIds = new Set<string>(opts.offered.map((s) => s.id));
  const raw = opts.workspace === "simple" ? SIMPLE_DOCK_SLOTS : (opts.fullSlots ?? SIMPLE_DOCK_SLOTS);
  const current = opts.currentBySlot ?? {};

  const entries: (ResolvedDockSlot | "|")[] = [];
  for (const item of raw) {
    if (item === "|") {
      if (entries.length > 0 && entries[entries.length - 1] !== "|") entries.push("|");
      continue;
    }
    const visible = item.tools.filter((id) => id.startsWith("motore:") ? opts.engineReady !== false : offeredIds.has(id));
    if (visible.length === 0) continue;
    const saved = current[item.slot];
    const activeId = saved && visible.includes(saved) ? saved : visible[0]!;
    entries.push({
      slot: item.slot,
      activeId,
      tools: visible,
      ...(item.labelKey ? { labelKey: item.labelKey } : {}),
    });
  }
  if (entries[entries.length - 1] === "|") entries.pop();

  const rawPinned = opts.workspace === "simple" ? opts.pinned.simple : opts.pinned.full;
  const pinned = rawPinned
    .filter((id) => (id.startsWith("motore:") ? opts.engineReady !== false : offeredIds.has(id)))
    .slice(0, PINNED_MAX);

  return { entries, pinned };
}

/// Fissa o sfissa uno strumento nello spazio corrente; oltre `PINNED_MAX` (6)
/// il settimo toglie il più vecchio (`svzPinClick`, `svg-v27.js`).
export function togglePinnedTool(
  prefs: PinnedToolsPrefs,
  workspace: Workspace,
  toolId: string,
): PinnedToolsPrefs {
  const list = workspace === "simple" ? prefs.simple : prefs.full;
  const exists = list.includes(toolId);
  const next = exists
    ? list.filter((id) => id !== toolId)
    : [...list, toolId].slice(-PINNED_MAX);
  return workspace === "simple"
    ? { ...prefs, simple: next }
    : { ...prefs, full: next };
}
