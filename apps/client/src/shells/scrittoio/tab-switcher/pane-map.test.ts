// @vitest-environment happy-dom
// La mappa minuscola dei riquadri `.ph-map` (T16).
import { describe, expect, it } from "vitest";
import type { LayoutNode } from "../../../state/layout";
import { createPaneMap, layoutRects } from "./pane-map";

describe("pane-map (T16)", () => {
  it("calcola i rettangoli normalizzati per foglie e divisioni annidate", () => {
    const tree: LayoutNode = {
      k: "split",
      dir: "row",
      children: [
        { k: "leaf", pane: "p1" },
        {
          k: "split",
          dir: "col",
          children: [
            { k: "leaf", pane: "p2" },
            { k: "leaf", pane: "p3" },
          ],
        },
      ],
    };
    const rects = layoutRects(tree);
    expect(rects).toEqual([
      { paneId: "p1", x: 0, y: 0, w: 0.5, h: 1 },
      { paneId: "p2", x: 0.5, y: 0, w: 0.5, h: 0.5 },
      { paneId: "p3", x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
    ]);
  });

  it("disegna un rettangolo per riquadro e segna .on quelli che mostrano il file", () => {
    const tree: LayoutNode = {
      k: "split",
      dir: "row",
      children: [
        { k: "leaf", pane: "p1" },
        { k: "leaf", pane: "p2" },
      ],
    };
    const svg = createPaneMap(tree, (id) => id === "p2");
    expect(svg.getAttribute("class")).toBe("ph-map");
    const rects = [...svg.querySelectorAll("rect")];
    expect(rects).toHaveLength(2);
    expect(rects[0]!.getAttribute("class")).toBeNull();
    expect(rects[1]!.getAttribute("class")).toBe("on");
  });
});
