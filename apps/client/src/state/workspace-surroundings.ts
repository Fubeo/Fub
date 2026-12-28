// Ciò che sta attorno ai riquadri in un workspace: cartelle aperte, spazio
// attivo e geometria delle barre laterali.
import { captureShellGeometry, restoreShellGeometry, type ShellGeometry } from "./shell-geometry";
import { emit, saveActiveSpace, saveExpanded, state } from "./store";

export interface WorkspaceSurroundings {
  readonly expanded: readonly string[];
  readonly activeSpace: string | null;
  readonly geometry?: ShellGeometry;
}

/// Fotografa lo stato attuale attorno ai riquadri, in copie indipendenti.
export function captureSurroundings(): WorkspaceSurroundings {
  return {
    expanded: [...state.expanded],
    activeSpace: state.activeSpace,
    geometry: captureShellGeometry(),
  };
}

/// Applica cartelle, spazio attivo e geometria delle barre laterali.
export function applySurroundings(s: WorkspaceSurroundings): void {
  state.expanded = new Set(s.expanded);
  state.activeSpace = s.activeSpace && state.meta.spaces.includes(s.activeSpace) ? s.activeSpace : null;
  saveExpanded("vault");
  saveActiveSpace("vault");
  emit("organization");
  if (s.geometry) restoreShellGeometry(s.geometry);
}
