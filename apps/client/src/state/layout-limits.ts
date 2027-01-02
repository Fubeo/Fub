// Limiti e misure dei riquadri affiancati (`piano/cornice-finestra`, T6).
// Costanti e adattamento delle proporzioni trasposti da `PLAN-ui/src/panes.js`
// (riga 10 e `layFit` 234).
import { paneMax } from "./chrome-prefs";
import type { Layout } from "./layout";


/// Quanti riquadri sono aperti in `l`.
export function paneCount(l: Layout): number {
  return Object.keys(l.panes).length;
}

/// Dice se si può ancora dividere un riquadro senza superare `chrome.panes.max`.
/// Una disposizione salvata con più riquadri si apre intera (D7): questo limite
/// frena solo le nuove divisioni.
export function canSplit(l: Layout): boolean {
  return paneCount(l) < paneMax();
}
