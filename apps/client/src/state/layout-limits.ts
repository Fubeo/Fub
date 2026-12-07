// Limiti e misure dei riquadri affiancati (`piano/cornice-finestra`, T6).
// Costanti e adattamento delle proporzioni trasposti da `PLAN-ui/src/panes.js`
// (riga 10 e `layFit` 234).
import { paneMax } from "./chrome-prefs";
import type { Layout, LayoutNode } from "./layout";

/// Larghezza minima di un foglio affiancato (px, `panes.js` 10).
export const PANE_MIN = 300;
/// Altezza minima di un foglio impilato (px, `panes.js` 10).
export const PANE_MIN_H = 180;
/// Spazio fra due carte affiancate (px, `panes.js` 10).
export const PANE_GAP = 8;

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

/// Larghezza minima dell'albero di riquadri `node` (px).
export function minPaneWidth(node: LayoutNode): number {
  if (node.k === "leaf") return PANE_MIN;
  if (node.dir === "row") {
    return node.children.reduce((sum, child) => sum + minPaneWidth(child), 0)
      + PANE_GAP * (node.children.length - 1);
  }
  return Math.max(...node.children.map(minPaneWidth));
}

/// Altezza minima dell'albero di riquadri `node` (px).
export function minPaneHeight(node: LayoutNode): number {
  if (node.k === "leaf") return PANE_MIN_H;
  if (node.dir === "col") {
    return node.children.reduce((sum, child) => sum + minPaneHeight(child), 0);
  }
  return Math.max(...node.children.map(minPaneHeight));
}

/// Dice se aggiungere un riquadro in direzione `dir` entra nella finestra `width × height`.
export function fitsSplit(dir: "row" | "col", width: number, height: number, l: Layout): boolean {
  if (width <= 0 || height <= 0) return true;
  if (dir === "row") return minPaneWidth(l.tree) + PANE_MIN + PANE_GAP <= width;
  return minPaneHeight(l.tree) + PANE_MIN_H <= height;
}

/// Adatta le frazioni `sizes` di `node` dentro `width × height` perché nessun
/// foglio scenda sotto `PANE_MIN` / `PANE_MIN_H` quando lo spazio c'è; se non
/// basta per tutti, divide secondo i minimi (`panes.js` `layFit` 234).
export function fitLayoutSizes(node: LayoutNode, width: number, height: number): void {
  if (node.k === "leaf" || width <= 0 || height <= 0) return;
  const row = node.dir === "row";
  const total = row ? width - PANE_GAP * (node.children.length - 1) : height;
  if (total <= 0) return;
  const mins = node.children.map((child) => (row ? minPaneWidth(child) : minPaneHeight(child)) / total);
  const need = mins.reduce((a, b) => a + b, 0);
  const current = node.sizes && node.sizes.length === node.children.length
    ? node.sizes
    : node.children.map(() => 1 / node.children.length);
  if (need >= 1) {
    node.sizes = mins.map((m) => m / need);
  } else {
    const pinned = new Set<number>();
    let sizes = current.slice();
    for (;;) {
      const idx = sizes.findIndex((x, i) => !pinned.has(i) && x < mins[i]! - 1e-6);
      if (idx < 0) break;
      pinned.add(idx);
      const fixed = [...pinned].reduce((acc, i) => acc + mins[i]!, 0);
      const free = sizes.reduce((acc, x, i) => acc + (pinned.has(i) ? 0 : x), 0);
      sizes = sizes.map((x, i) => (pinned.has(i) ? mins[i]! : free > 0 ? (x * (1 - fixed)) / free : x));
    }
    node.sizes = sizes;
  }
  node.children.forEach((child, i) => {
    const share = total * node.sizes![i]!;
    fitLayoutSizes(child, row ? share : width, row ? height : share);
  });
}
