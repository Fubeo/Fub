// Posizionamento e stesura sicura delle etichette del grafo locale (`PLAN.md` Piano 5 T16).
// Porting tipato di `vicini.js` righe 176–229: usa `createElementNS` + `textContent` (mai `innerHTML`).

import type { LocalNodeLabel, LocalNodeSprite } from "../grafo/vicini/anim";

const SVG_NS = "http://www.w3.org/2000/svg";
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export type LabelSide = "l" | "r" | "t" | "b";
export type LabelBox = readonly [number, number, number, number];

export interface PlacedLabel extends LocalNodeLabel {
  readonly on: true;
  readonly side: LabelSide;
  readonly anchor: "start" | "middle" | "end";
  readonly lines: readonly string[];
  readonly dx: number;
  readonly dy: number;
  readonly box: LabelBox | readonly [];
}

export interface LabelStageMetrics {
  readonly width: number;
  readonly height: number;
  readonly fontFamily?: string;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

export function lgvMeasure(txt: string, center: boolean, fontFamily = "sans-serif"): number {
  if (measureCtx === undefined) {
    try {
      measureCtx = document.createElement("canvas").getContext("2d");
    } catch {
      measureCtx = null;
    }
  }
  if (!measureCtx) {
    return txt.length * (center ? 7 : 6.5);
  }
  measureCtx.font = `${center ? 600 : 500} ${center ? 12 : 11}px ${fontFamily || "sans-serif"}`;
  return measureCtx.measureText(txt).width;
}

export function lgvCut(text: string, avail: number, center: boolean, fontFamily?: string): string {
  let out = text;
  while (lgvMeasure(out, center, fontFamily) > avail && out.length > 4) {
    out = `${out.slice(0, -2).trimEnd()}…`;
  }
  return out;
}

export function lgvWrap(
  text: string,
  avail: number,
  center: boolean,
  fontFamily?: string,
): readonly [string, string] | null {
  const words = text.split(/\s+/);
  let l1 = "";
  let i = 0;
  while (i < words.length && lgvMeasure(l1 ? `${l1} ${words[i]}` : words[i]!, center, fontFamily) <= avail) {
    l1 = l1 ? `${l1} ${words[i]}` : words[i]!;
    i += 1;
  }
  if (!l1) return null;
  const l2 = lgvCut(words.slice(i).join(" "), avail, center, fontFamily);
  return [l1, l2];
}

export function lgvSides(
  depth: number,
  x0: number,
  y0: number,
  stage: LabelStageMetrics,
): readonly LabelSide[] {
  if (depth === 0) return ["b", "t"];
  const a = Math.atan2(y0 - stage.height / 2, x0 - stage.width / 2);
  const cos = Math.cos(a);
  const up = Math.sin(a) < 0;
  const v: readonly LabelSide[] = up ? ["t", "b"] : ["b", "t"];
  return Math.abs(cos) > 0.2 ? [cos > 0 ? "r" : "l", ...v] : v;
}

export function lgvLabelFor(
  node: { readonly d: number; readonly tr: number },
  title: string,
  x0: number,
  y0: number,
  tight: boolean,
  side: LabelSide,
  stage: LabelStageMetrics,
): PlacedLabel | null {
  const { width: W, height: H, fontFamily } = stage;
  const c = node.d === 0;
  const r = node.tr;
  const LH = c ? 14 : 13;

  let x = x0;
  let avail = Math.min(W - 12, c ? 180 : 104);
  if (side === "r") {
    x = x0 + r + 5;
    avail = W - 6 - x;
  } else if (side === "l") {
    x = x0 - r - 5;
    avail = x - 6;
  }
  if (avail < (tight ? 1 : 34)) return null;

  let lines: readonly string[] = [title];
  if (lgvMeasure(title, c, fontFamily) > avail) {
    if (tight) return null;
    const wrapped = lgvWrap(title, avail, c, fontFamily);
    if (!wrapped) return null;
    lines = wrapped;
  }

  const w = Math.max(...lines.map((line) => lgvMeasure(line, c, fontFamily)));
  const n = lines.length;
  const anchor: "start" | "middle" | "end" = side === "r" ? "start" : side === "l" ? "end" : "middle";

  let y =
    anchor !== "middle"
      ? y0 + 4 - ((n - 1) * LH) / 2
      : side === "t"
        ? y0 - r - 5 - (n - 1) * LH
        : y0 + r + (c ? 15 : 13);

  if (anchor === "middle") x = clamp(x, 6 + w / 2, W - 6 - w / 2);
  y = clamp(y, 12, H - 5 - (n - 1) * LH);

  const bx = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
  return {
    on: true,
    side,
    anchor,
    lines,
    dx: x - x0,
    dy: y - y0,
    box: [bx - 2, y - 10, bx + w + 2, y + (n - 1) * LH + 3],
  };
}

export function lgvLabelTight(
  node: { readonly d: number; readonly tx: number; readonly ty: number; readonly tr: number },
  title: string,
  stage: LabelStageMetrics,
): PlacedLabel {
  for (const side of lgvSides(node.d, node.tx, node.ty, stage)) {
    const placed = lgvLabelFor(node, title, node.tx, node.ty, true, side, stage);
    if (placed) return placed;
  }
  const c = node.d === 0;
  const side: LabelSide = node.ty < stage.height / 2 || c ? "t" : "b";
  const cut = lgvCut(title, stage.width - 12, c, stage.fontFamily);
  const w = lgvMeasure(cut, c, stage.fontFamily);
  const x = clamp(node.tx, 6 + w / 2, stage.width - 6 - w / 2);
  const y = clamp(side === "t" ? node.ty - node.tr - 5 : node.ty + node.tr + 13, 12, stage.height - 5);
  return {
    on: true,
    side,
    anchor: "middle",
    lines: [cut],
    dx: x - node.tx,
    dy: y - node.ty,
    box: [],
  };
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}

export function lgvLabels(
  nodes: ReadonlyMap<string, LocalNodeSprite>,
  titleOf: (id: string) => string,
  stage: LabelStageMetrics,
): void {
  const live = [...nodes.values()]
    .filter((s) => s.to === 1)
    .sort((a, b) => a.d - b.d || titleOf(a.id).localeCompare(titleOf(b.id), undefined, { numeric: true }));

  const boxes: LabelBox[] = [];
  const discs = live.map((s) => ({
    node: s,
    box: [s.tx - s.tr - 1, s.ty - s.tr - 1, s.tx + s.tr + 1, s.ty + s.tr + 1] as LabelBox,
  }));

  for (const s of live) {
    s.next = { on: false };
    if (s.d > 1) continue;
    const title = titleOf(s.id);
    for (const side of lgvSides(s.d, s.tx, s.ty, stage)) {
      const placed = lgvLabelFor(s, title, s.tx, s.ty, false, side, stage);
      if (!placed || placed.box.length !== 4) continue;
      const box = placed.box as LabelBox;
      if (
        s.d === 0 ||
        (!boxes.some((b) => boxesOverlap(b, box)) &&
          !discs.some((d) => d.node !== s && boxesOverlap(d.box, box)))
      ) {
        boxes.push(box);
        s.next = placed;
        break;
      }
    }
  }
}

export function lgvText(node: Pick<LocalNodeSprite, "d" | "t">, label: LocalNodeLabel): void {
  const doc = node.t.ownerDocument;
  const lines = label.lines ?? [];
  const lh = node.d === 0 ? 14 : 13;
  const spans: SVGTSpanElement[] = [];
  for (let i = 0; i < lines.length; i++) {
    const tspan = doc.createElementNS(SVG_NS, "tspan");
    tspan.setAttribute("x", "0");
    tspan.setAttribute("dy", String(i === 0 ? 0 : lh));
    tspan.textContent = lines[i]!;
    spans.push(tspan);
  }
  node.t.replaceChildren(...spans);
  if (label.anchor) node.t.setAttribute("text-anchor", label.anchor);
}

export function lgvLabApply(node: LocalNodeSprite, label: LocalNodeLabel): void {
  node.lab = label;
  if (label.on) lgvText(node, label);
  node.t.classList.toggle("on", Boolean(label.on));
}
