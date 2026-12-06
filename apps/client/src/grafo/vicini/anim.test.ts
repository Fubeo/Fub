// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { lgvAnim, lgvEdgeD, type LocalEdgeSprite, type LocalNodeSprite } from "./anim";

const SVG_NS = "http://www.w3.org/2000/svg";

function makeNode(id: string, x: number, y: number, tx: number, ty: number, to = 1): LocalNodeSprite {
  return {
    id,
    d: 0,
    x,
    y,
    o: 1,
    r: 6,
    tx,
    ty,
    to,
    tr: 6,
    fx: x,
    fy: y,
    fo: 1,
    fr: 6,
    lab: { on: false },
    g: document.createElementNS(SVG_NS, "g"),
    c: document.createElementNS(SVG_NS, "circle"),
    h: document.createElementNS(SVG_NS, "circle"),
    t: document.createElementNS(SVG_NS, "text"),
  };
}

describe("grafo/vicini/anim (Piano 5 T16)", () => {
  it("disegna archi orientati dai bordi con punte fw/bw e salta se i nodi sono sovrapposti", () => {
    expect(lgvEdgeD({ x: 0, y: 0, r: 6 }, { x: 10, y: 0, r: 6 }, true, false)).toBe("");
    const dFw = lgvEdgeD({ x: 0, y: 0, r: 6 }, { x: 100, y: 0, r: 6 }, true, false);
    expect(dFw).toContain("M8.0 0.0L92.0 0.0");
    expect(dFw.split("M").length - 1).toBe(2); // linea + 1 punta

    const dBoth = lgvEdgeD({ x: 0, y: 0, r: 6 }, { x: 100, y: 0, r: 6 }, true, true);
    expect(dBoth.split("M").length - 1).toBe(3); // linea + 2 punte
  });

  it("completa subito con dur=0 rimuovendo nodi/archi in uscita", () => {
    const svg = document.createElementNS(SVG_NS, "svg");
    const keep = makeNode("a", 0, 0, 50, 60, 1);
    const drop = makeNode("b", 10, 10, 10, 10, 0);
    const edgeEl = document.createElementNS(SVG_NS, "path");
    svg.append(keep.g, keep.t, drop.g, drop.t, edgeEl);

    const nodes = new Map([
      ["a", keep],
      ["b", drop],
    ]);
    const edges = new Map<string, LocalEdgeSprite>([
      ["a-b", { a: "a", b: "b", fw: true, bw: false, o: 1, to: 0, fo: 1, el: edgeEl }],
    ]);

    const onEnd = vi.fn();
    lgvAnim({ nodes, edges, applyLabel: vi.fn(), onEnd }, 0);

    expect(keep.x).toBe(50);
    expect(keep.y).toBe(60);
    expect(nodes.has("b")).toBe(false);
    expect(edges.has("a-b")).toBe(false);
    expect(svg.contains(drop.g)).toBe(false);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
