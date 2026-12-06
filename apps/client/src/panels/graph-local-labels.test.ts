// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { LocalNodeSprite } from "../grafo/vicini/anim";
import { lgvLabApply, lgvLabels, lgvLabelTight, lgvMeasure, lgvWrap } from "./graph-local-labels";

const SVG_NS = "http://www.w3.org/2000/svg";

function makeSprite(id: string, d: number, tx: number, ty: number): LocalNodeSprite {
  return {
    id,
    d,
    x: tx,
    y: ty,
    o: 1,
    r: d === 0 ? 7 : 5,
    tx,
    ty,
    to: 1,
    tr: d === 0 ? 7 : 5,
    fx: tx,
    fy: ty,
    fo: 1,
    fr: 5,
    lab: { on: false },
    g: document.createElementNS(SVG_NS, "g"),
    c: document.createElementNS(SVG_NS, "circle"),
    h: document.createElementNS(SVG_NS, "circle"),
    t: document.createElementNS(SVG_NS, "text"),
  };
}

describe("panels/graph-local-labels (Piano 5 T16)", () => {
  it("misura senza lanciare in happy-dom, spezza su due righe, evita collisioni e scrive tspan via textContent", () => {
    expect(lgvMeasure("Nota", true)).toBeGreaterThan(0);
    const wrapped = lgvWrap("Una nota con un titolo piuttosto lungo", 90, false);
    expect(wrapped).not.toBeNull();
    expect(wrapped).toHaveLength(2);

    const stage = { width: 260, height: 220 };
    const center = makeSprite("n0", 0, 130, 110);
    const right = makeSprite("n1", 1, 195, 110);
    const far = makeSprite("n2", 2, 230, 110);
    const nodes = new Map([
      ["n0", center],
      ["n1", right],
      ["n2", far],
    ]);
    const titles: Record<string, string> = {
      n0: "Centro <sicuro>",
      n1: "Vicino destro",
      n2: "Secondo anello",
    };

    lgvLabels(nodes, (id) => titles[id]!, stage);
    expect(center.next?.on).toBe(true);
    expect(right.next?.on).toBe(true);
    // I nodi del 2° anello restano spenti di default (si accendono al passaggio)
    expect(far.next?.on).toBe(false);

    // lgvLabApply crea <tspan> con textContent senza interpretare HTML
    lgvLabApply(center, center.next!);
    expect(center.t.classList.contains("on")).toBe(true);
    expect(center.t.querySelectorAll("tspan")).toHaveLength(1);
    expect(center.t.textContent).toBe("Centro <sicuro>");

    // Hover sul 2° anello calcola comunque un'etichetta compatta
    const tight = lgvLabelTight(far, titles.n2!, stage);
    expect(tight.on).toBe(true);
    expect(tight.lines).toHaveLength(1);
  });
});
