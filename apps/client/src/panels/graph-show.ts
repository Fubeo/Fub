// Porta in vista il grafo grande (portato da `PLAN-ui/vicini.js` righe 314–319, T15).
// Non nomina mai il letterale della vista (`graph_has_two_halves.rs`): passa da `graph.open`.
import { closePane, focusPane, layout, pane, panes, split } from "../state/layout";
import { launchCommand } from "../ui/commands";
import { focusedGraphPane, graphPanes } from "./graph-pane";

export function showGraph(): boolean {
  const existing = focusedGraphPane() ?? graphPanes()[0];
  if (existing) {
    const paneId = existing.host.closest<HTMLElement>("[data-pane]")?.dataset.pane;
    if (paneId) {
      focusPane(paneId);
      return true;
    }
  }

  const origin = layout.focus;
  const other = panes().find((id) => id !== origin);
  let created: string | null = null;
  if (other) {
    focusPane(other);
  } else {
    created = split(origin, "row");
  }

  const ok = launchCommand("graph.open");
  if (!ok) {
    if (created && (pane(created)?.tabs.length ?? 0) === 0) {
      closePane(created);
    }
    focusPane(origin);
  }
  return ok;
}
