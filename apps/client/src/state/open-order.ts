// Ordine d'uso dei file aperti in tutta la finestra (`piano/cornice-finestra`, T16).
// Non si salva su disco: si aggiorna ogni volta che un file o una vista va in
// vista in un riquadro, e si pota contro le linguette vive del layout.
import { activeTab, layout, type Layout, type Tab } from "./layout";
import { on } from "./store";

export interface OpenOrderEntry {
  readonly key: string;
  readonly tab: Tab;
  readonly paneId: string;
}

let history: OpenOrderEntry[] = [];
let listening = false;

export function tabKey(tab: Tab): string {
  if (tab.k === "doc") return `doc:${tab.doc}`;
  if (tab.k === "shell") return `shell:${tab.shell}`;
  return `view:${tab.view}`;
}

/// Registra che `tab` è appena andato in vista in `paneId`.
export function recordOpenEntry(paneId: string, tab: Tab): void {
  const key = tabKey(tab);
  history = [{ key, tab, paneId }, ...history.filter((entry) => entry.key !== key)];
}

/// Sincronizza la storia con lo stato attuale del layout.
export function syncOpenOrder(l: Layout = layout): void {
  const live = new Map<string, OpenOrderEntry>();
  for (const [paneId, p] of Object.entries(l.panes)) {
    for (const tab of p.tabs) {
      const key = tabKey(tab);
      if (!live.has(key) || paneId === l.focus) {
        live.set(key, { key, tab, paneId });
      }
    }
  }
  history = history
    .filter((entry) => live.has(entry.key))
    .map((entry) => live.get(entry.key)!);
  const current = activeTab(l.focus, l);
  if (current) recordOpenEntry(l.focus, current);
  for (const [key, entry] of live) {
    if (!history.some((each) => each.key === key)) history.push(entry);
  }
}

/// Avvia l'ascolto automatico del layout per mantenere aggiornato l'ordine.
export function ensureOpenOrder(): void {
  if (listening) return;
  listening = true;
  syncOpenOrder();
  on("layout", () => syncOpenOrder());
  on("active-doc", () => syncOpenOrder());
}

/// Elenco ordinato dal più recente dei file/viste aperti nella finestra.
export function openEntries(l: Layout = layout): readonly OpenOrderEntry[] {
  syncOpenOrder(l);
  return [...history];
}

/// Ripulisce lo stato (per i test).
export function resetOpenOrder(): void {
  history = [];
}
