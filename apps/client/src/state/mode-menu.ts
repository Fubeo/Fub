// Il menu delle modalità di un riquadro: lo stesso per il bottone della
// testata, per la banda e per la testata del telefono. Ordine, icone e
// scorciatoie si decidono qui, una volta sola.
//
// L'ordine è quello in cui la superficie dichiara le modalità, come nel
// simulatore (`sheet.js` 195-224), dove ogni editor ha il suo; le voci stanno
// senza righe fra loro, sotto la testata sola «Modalità».
// Le scorciatoie sono quelle dei comandi che portano alla stessa modalità,
// lette da `allCommands()`: se la persona ne ha cambiata una, il menu dice la
// sua.

import type { PaneMode } from "../host/contract";
import type { SurfaceMode } from "../editors/core/registry";
import { toggleCounterpart } from "../editors/core/surface-modes";
import { t } from "../i18n/strings";
import { GRAPH_MODES, graphPaneOf, setGraphMode, type GraphMode } from "../panels/graph-pane";
import { allCommands, displayBinding } from "../ui/commands";
import { icon } from "../ui/icons";
import { closeContextMenu, showContextMenu, type MenuItem } from "../ui/menu";
import { paneOf, selectedMode, setMode } from "./document-controller";
import { focusPane, pane as paneState } from "./layout";
import { on } from "./store";

/// La figura di una modalità che non ne dichiara una sua, o ne dichiara una
/// che `ui/icons.ts` non sa disegnare: quella del suo ruolo.
const ROLE_ICONS: Readonly<Record<PaneMode, string>> = {
  live_preview: "pen",
  source: "code",
  reading: "owl",
};

/// L'icona con cui si disegna `mode`: la sua, se il set la conosce, sennò
/// quella del ruolo.
export function modeIcon(mode: SurfaceMode): string {
  return mode.icon && icon(mode.icon) !== "" ? mode.icon : ROLE_ICONS[mode.contextMode];
}

/// Le modalità di `modes` nell'ordine del menu: quello in cui la superficie le
/// dichiara, come nel simulatore (`sheet.js` 195-224), dove ogni editor ha il
/// suo (il disegno e il PDF mettono la Visualizzazione in cima, la nota la
/// Lettura in fondo).
export function orderedModes(modes: readonly SurfaceMode[]): SurfaceMode[] {
  return [...modes];
}

/// Il comando che porta a `mode`, come lo cercano i comandi della shell: `Mod-e`
/// per la compagna di quella d'apertura; per le altre, per ruolo, e del ruolo
/// la prima modalità dichiarata. Le altre di uno stesso ruolo non ne hanno uno.
function commandOf(mode: SurfaceMode, modes: readonly SurfaceMode[], defaultMode: string | undefined): string | null {
  // `Mod-e` sta sulla compagna di quella d'apertura (`toggleCounterpart`), come
  // il suggerimento del simulatore (`sheet.js` 195-206).
  if (toggleCounterpart(modes, defaultMode)?.id === mode.id) return "shell.mode.reading";
  const first = modes.find((candidate) => candidate.contextMode === mode.contextMode);
  if (first !== mode) return null;
  switch (mode.contextMode) {
    case "live_preview":
      return "shell.mode.live";
    case "source":
      return "shell.mode.source";
    case "reading":
      // Una lettura che non è la compagna non ha un comando suo.
      return null;
  }
}

export interface ModeSummary {
  readonly icon: string;
  readonly label: string;
}

function graphModeMeta(mode: GraphMode): {
  readonly icon: string;
  readonly label: string;
  readonly description: string;
} {
  if (mode === "modifica") {
    return {
      icon: "pencil",
      label: t("grafo.mode.edit"),
      description: t("grafo.mode.edit.desc"),
    };
  }
  return {
    icon: "owl",
    label: t("grafo.mode.explore"),
    description: t("grafo.mode.explore.desc"),
  };
}

/// Riepilogo (icona ed etichetta) del modo attivo del grafo nel riquadro
/// `paneId`, oppure `null` se il riquadro non ospita un grafo montato.
export function graphModeSummary(paneId: string): ModeSummary | null {
  const gp = graphPaneOf(paneId);
  if (!gp) return null;
  const meta = graphModeMeta(gp.state().mode);
  return { icon: meta.icon, label: meta.label };
}

/// Le voci del menu delle modalità del riquadro `paneId`: vuoto se il
/// riquadro non c'è o la sua superficie ha una modalità sola (e non è un
/// grafo). Le scorciatoie sono quelle dei comandi disponibili adesso, che
/// seguono il riquadro a fuoco: `openModeMenu` gli dà il fuoco prima di
/// chiederle.
export function modeMenuItems(paneId: string): MenuItem[] {
  const r = paneOf(paneId);
  const modes = r?.surface?.modes ?? [];
  if (modes.length <= 1) {
    const gp = !r?.surface ? graphPaneOf(paneId) : null;
    if (!gp) return [];
    const activeMode = gp.state().mode;
    const group = t("document.toolbar.mode_heading");
    return GRAPH_MODES.map((mode, index) => {
      const meta = graphModeMeta(mode);
      const current = activeMode === mode;
      return {
        label: meta.label,
        description: meta.description,
        icon: meta.icon,
        group,
        ...(index === 0 ? { heading: true } : {}),
        choice: "radio" as const,
        checked: current,
        selected: current,
        run: () => {
          const live = graphPaneOf(paneId);
          if (!live || !paneState(paneId)) return;
          focusPane(paneId);
          setGraphMode(mode, live);
        },
      };
    });
  }
  const active = selectedMode(r);
  const bindings = new Map(allCommands().map((entry) => [entry.id, entry.binding]));
  // In testa il nome del menu, come nel prototipo (`sheet.js` 223: `{ h: 'Modalità' }`).
  const group = t("document.toolbar.mode_heading");
  return orderedModes(modes).map((mode, index) => {
    const command = commandOf(mode, modes, r?.surface?.defaultMode);
    const hint = command ? displayBinding(bindings.get(command)) : "";
    const current = active?.id === mode.id;
    const description = mode.description?.();
    return {
      label: mode.label(),
      ...(description ? { description } : {}),
      icon: modeIcon(mode),
      group,
      ...(index === 0 ? { heading: true } : {}),
      choice: "radio",
      checked: current,
      selected: current,
      ...(hint ? { hint } : {}),
      run: () => {
        // Il riquadro può essersi chiuso col menu aperto. E il menu, chiudendosi,
        // rende il fuoco a chi l'aveva prima, magari l'editor di un altro
        // riquadro: `setMode` cambia quello a fuoco, quindi il fuoco torna qui.
        if (!paneOf(paneId) || !paneState(paneId)) return;
        focusPane(paneId);
        void setMode(mode.id);
      },
    };
  });
}

/// Apre il menu delle modalità del riquadro `paneId` sotto `anchor`, che dice
/// con `aria-expanded` se è aperto. Il riquadro prende il fuoco prima, perché
/// le scorciatoie e la scelta siano le sue.
export function openModeMenu(anchor: HTMLElement, paneId: string, options: { onClose?: () => void; pointer?: boolean } = {}): void {
  focusPane(paneId);
  const items = modeMenuItems(paneId);
  if (items.length === 0) return;
  anchor.setAttribute("aria-expanded", "true");
  // Il menu vive col suo riquadro: se il riquadro si chiude (o la sua testata
  // si smonta) mentre il menu è aperto, il menu non resta a galla.
  let stopWatching: (() => void) | null = null;
  showContextMenu(anchor, items, {
    label: t("document.toolbar.mode_heading"),
    // Aperto col puntatore, nessuna voce è accesa: la modalità corrente la
    // dice la spunta, come nel simulatore (`core.js`, `m.focus()`); da
    // tastiera il fuoco va sulla voce, per scegliere con le frecce.
    ...(options.pointer !== undefined ? { pointer: options.pointer } : {}),
    onClose: () => {
      stopWatching?.();
      stopWatching = null;
      anchor.setAttribute("aria-expanded", "false");
      options.onClose?.();
    },
  });
  stopWatching = on("layout", () => {
    if (!paneState(paneId) || !anchor.isConnected) closeContextMenu();
  });
}
