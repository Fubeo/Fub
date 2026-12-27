// Regole pure di scambio e spostamento dei riquadri (`piano/cornice-finestra`, T6).
// Usate dal trascinamento della testata (T15): mantengono il fuoco sul riquadro
// mosso e non perdono nessuna linguetta.
import { layout, type Layout, type LayoutNode } from "./layout";

export type PaneEdge = "left" | "right" | "top" | "bottom";

function flatten(node: LayoutNode): LayoutNode {
  if (node.k === "leaf") return node;
  const children: LayoutNode[] = [];
  for (const raw of node.children) {
    const child = flatten(raw);
    if (child.k === "split" && child.dir === node.dir) children.push(...child.children);
    else children.push(child);
  }
  if (children.length === 1) return children[0]!;
  return { k: "split", dir: node.dir, children };
}

function swapInTree(node: LayoutNode, a: string, b: string): LayoutNode {
  if (node.k === "leaf") {
    if (node.pane === a) return { k: "leaf", pane: b };
    if (node.pane === b) return { k: "leaf", pane: a };
    return node;
  }
  const next: LayoutNode = {
    k: "split",
    dir: node.dir,
    children: node.children.map((child) => swapInTree(child, a, b)),
    ...(node.sizes ? { sizes: [...node.sizes] } : {}),
  };
  return next;
}

function detach(node: LayoutNode, id: string): LayoutNode | null {
  if (node.k === "leaf") return node.pane === id ? null : node;
  const kept: LayoutNode[] = [];
  for (const child of node.children) {
    const next = detach(child, id);
    if (next) kept.push(next);
  }
  if (kept.length === 0) return null;
  if (kept.length === 1) return kept[0]!;
  return { k: "split", dir: node.dir, children: kept };
}

function insertBeside(node: LayoutNode, target: string, id: string, edge: PaneEdge): LayoutNode {
  if (node.k === "leaf") {
    if (node.pane !== target) return node;
    const dir: "row" | "col" = edge === "left" || edge === "right" ? "row" : "col";
    const before = edge === "left" || edge === "top";
    const moved: LayoutNode = { k: "leaf", pane: id };
    return {
      k: "split",
      dir,
      children: before ? [moved, node] : [node, moved],
    };
  }
  return {
    k: "split",
    dir: node.dir,
    children: node.children.map((child) => insertBeside(child, target, id, edge)),
  };
}

/// Scambia la posizione di due riquadri nell'albero del layout, mantenendo
/// intatte tutte le loro linguette e il fuoco su `a`.
export function swapPanes(a: string, b: string, l: Layout = layout): boolean {
  if (a === b || !l.panes[a] || !l.panes[b]) return false;
  l.tree = swapInTree(l.tree, a, b);
  l.focus = a;
  return true;
}

/// Stacca il riquadro `id` e lo posa sul lato `edge` del riquadro `target`,
/// mantenendo intatte tutte le linguette e il fuoco su `id`.
export function movePane(id: string, target: string, edge: PaneEdge, l: Layout = layout): boolean {
  if (id === target || !l.panes[id] || !l.panes[target]) return false;
  const without = detach(l.tree, id);
  if (!without) return false;
  l.tree = flatten(insertBeside(without, target, id, edge));
  l.focus = id;
  return true;
}

/// Stacca il riquadro `id` e lo posa lungo l'intero lato esterno `edge`
/// dell'area, mantenendo intatte tutte le linguette e il fuoco su `id`.
export function movePaneOuter(id: string, edge: PaneEdge, l: Layout = layout): boolean {
  if (!l.panes[id]) return false;
  const without = detach(l.tree, id);
  if (!without) return false;
  const dir: "row" | "col" = edge === "left" || edge === "right" ? "row" : "col";
  const before = edge === "left" || edge === "top";
  const moved: LayoutNode = { k: "leaf", pane: id };
  l.tree = flatten({
    k: "split",
    dir,
    children: before ? [moved, without] : [without, moved],
  });
  l.focus = id;
  return true;
}
