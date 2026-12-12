// Sostando su una cartella chiusa durante un trascinamento la si apre, come in
// ogni file manager: così si arriva a una destinazione annidata senza mollare
// la nota. Il timer ha un solo posto e un solo padrone (`mountExplorer`, che
// lo spegne alla chiusura); chi trascina dice se il gesto è ancora in corso e
// come ridisegnare (`hoverOpen` di `explorer.ts`).
import { saveExpanded, state } from "../state/store";

const HOVER_OPEN_MS = 700;

let hoverPath: string | null = null;

let hoverTimer: ReturnType<typeof setTimeout> | undefined;

export function cancelHoverOpen(): void {
  clearTimeout(hoverTimer);
  hoverTimer = undefined;
  hoverPath = null;
}

/// La sosta in corso è su `path`.
export function hoverOpening(path: string): boolean {
  return hoverPath === path;
}

export function scheduleHoverOpen(path: string, dragging: () => boolean, redraw: () => void): void {
  if (hoverPath === path) return;
  cancelHoverOpen();
  if (state.expanded.has(path)) return;
  hoverPath = path;
  hoverTimer = setTimeout(() => {
    hoverTimer = undefined;
    hoverPath = null;
    // Un solo apri: se nel frattempo si è aperta da un'altra strada, resta così.
    if (!dragging() || state.expanded.has(path)) return;
    state.expanded.add(path);
    saveExpanded();
    redraw();
  }, HOVER_OPEN_MS);
}
