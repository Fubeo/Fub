// La mappa minuscola dei riquadri (`.ph-map`, `piano/cornice-finestra`, T16,
// `PLAN-ui/src/panes.js` 226 `paneMap`): un SVG con un rettangolo per riquadro,
// acceso (`.on`) sui riquadri che mostrano il file.
import type { LayoutNode } from "../../../state/layout";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface NormalizedPaneRect {
  readonly paneId: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/// Calcola i rettangoli normalizzati `[0..1]` di ogni riquadro nell'albero.
export function layoutRects(node: LayoutNode, x = 0, y = 0, w = 1, h = 1): NormalizedPaneRect[] {
  if (node.k === "leaf") return [{ paneId: node.pane, x, y, w, h }];
  const n = node.children.length;
  if (n === 0) return [];
  const raw = node.sizes && node.sizes.length === n ? node.sizes : node.children.map(() => 1 / n);
  const sum = raw.reduce((acc, v) => acc + v, 0) || 1;
  const out: NormalizedPaneRect[] = [];
  let cursor = 0;
  node.children.forEach((child, index) => {
    const frac = raw[index]! / sum;
    if (node.dir === "row") {
      out.push(...layoutRects(child, x + cursor * w, y, frac * w, h));
    } else {
      out.push(...layoutRects(child, x, y + cursor * h, w, frac * h));
    }
    cursor += frac;
  });
  return out;
}

/// Crea l'SVG `.ph-map` per l'albero `tree`, accendendo i riquadri per cui
/// `isOn(paneId)` è vero.
export function createPaneMap(
  tree: LayoutNode,
  isOn: (paneId: string) => boolean,
  width = 16,
  height = 12,
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ph-map");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("aria-hidden", "true");

  const gap = 1.5;
  for (const r of layoutRects(tree)) {
    const rect = document.createElementNS(SVG_NS, "rect");
    const rx = Math.round((r.x * width + gap / 2) * 10) / 10;
    const ry = Math.round((r.y * height + gap / 2) * 10) / 10;
    const rw = Math.max(2, Math.round((r.w * width - gap) * 10) / 10);
    const rh = Math.max(2, Math.round((r.h * height - gap) * 10) / 10);
    rect.setAttribute("x", String(rx));
    rect.setAttribute("y", String(ry));
    rect.setAttribute("width", String(rw));
    rect.setAttribute("height", String(rh));
    rect.setAttribute("rx", "1.5");
    if (isOn(r.paneId)) rect.setAttribute("class", "on");
    svg.append(rect);
  }
  return svg;
}
