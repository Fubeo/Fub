// L'ordine in cui i riquadri hanno avuto il fuoco (`piano/cornice-finestra`, T15).
// Usato da `openDocumentAside` per scegliere in quale riquadro aprire un file
// quando ce ne sono già due o più (o si è al tetto `paneMax`).
import { layout } from "./layout";
import { on } from "./store";

/// I riquadri dal più recente al meno recente.
let order: string[] = [];
let listening = false;

/// Segna che `id` ha appena ricevuto il fuoco.
export function recordPaneFocus(id: string): void {
  if (!id) return;
  order = [id, ...order.filter((each) => each !== id)];
}

/// Rimuove un riquadro chiuso dall'elenco di recenza.
export function forgetPane(id: string): void {
  order = order.filter((each) => each !== id);
}

/// Ripulisce l'elenco (i test).
export function resetPaneRecency(): void {
  order = [];
}

/// Avvia l'ascolto automatico dei cambi di fuoco sul layout.
export function ensurePaneRecency(): void {
  if (listening) return;
  listening = true;
  if (layout.focus) recordPaneFocus(layout.focus);
  const sync = (): void => {
    const alive = new Set(Object.keys(layout.panes));
    order = order.filter((id) => alive.has(id));
    if (layout.focus && alive.has(layout.focus)) recordPaneFocus(layout.focus);
  };
  on("layout", sync);
  on("active-doc", sync);
}

/// Il riquadro diverso da `from` che ha avuto il fuoco più di recente fra
/// quelli presenti in `existing` (di serie `Object.keys(layout.panes)`).
/// Se nessun altro riquadro è nella storia, ripiega sul primo riquadro vivo
/// diverso da `from`; `null` se esiste solo `from`.
export function recentOther(from: string, existing: Iterable<string> = Object.keys(layout.panes)): string | null {
  const alive = [...existing];
  const aliveSet = new Set(alive);
  for (const id of order) {
    if (id !== from && aliveSet.has(id)) return id;
  }
  return alive.find((id) => id !== from) ?? null;
}
