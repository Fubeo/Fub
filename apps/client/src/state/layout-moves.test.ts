import { describe, expect, it } from "vitest";
import { defaultLayout, openIn, panes, split } from "./layout";
import { movePane, swapPanes } from "./layout-moves";

describe("layout-moves", () => {
  it("swapPanes scambia due riquadri senza perdere linguette e tiene il fuoco sul primo", () => {
    const l = defaultLayout();
    openIn("main", "prima.md", l);
    const right = split("main", "row", l)!;
    openIn(right, "seconda.md", l);
    expect(panes(l)).toEqual(["main", right]);

    expect(swapPanes("main", right, l)).toBe(true);
    expect(panes(l)).toEqual([right, "main"]);
    expect(l.focus).toBe("main");
    expect(l.panes["main"]!.tabs).toEqual([{ k: "doc", doc: "prima.md" }]);
    expect(l.panes[right]!.tabs).toEqual([{ k: "doc", doc: "seconda.md" }]);

    // Casi limite: stesso riquadro o id inesistente.
    expect(swapPanes("main", "main", l)).toBe(false);
    expect(swapPanes("main", "manca", l)).toBe(false);
  });

  it("movePane sposta un riquadro sui quattro lati (left, right, top, bottom) senza perdere linguette", () => {
    const l = defaultLayout();
    openIn("main", "a.md", l);
    const p2 = split("main", "row", l)!;
    openIn(p2, "b.md", l);
    const p3 = split(p2, "row", l)!;
    openIn(p3, "c.md", l);

    // left: p3 davanti a main
    expect(movePane(p3, "main", "left", l)).toBe(true);
    expect(panes(l)).toEqual([p3, "main", p2]);
    expect(l.focus).toBe(p3);
    expect(l.panes[p3]!.tabs).toEqual([{ k: "doc", doc: "c.md" }]);

    // right: p3 a destra di p2
    expect(movePane(p3, p2, "right", l)).toBe(true);
    expect(panes(l)).toEqual(["main", p2, p3]);
    expect(l.focus).toBe(p3);

    // top: p3 sopra main
    expect(movePane(p3, "main", "top", l)).toBe(true);
    expect(l.focus).toBe(p3);
    expect(l.tree.k).toBe("split");
    if (l.tree.k === "split") {
      expect(l.tree.dir).toBe("row");
      expect(l.tree.children[0]!.k).toBe("split");
      if (l.tree.children[0]!.k === "split") {
        expect(l.tree.children[0]!.dir).toBe("col");
        expect(l.tree.children[0]!.children).toEqual([{ k: "leaf", pane: p3 }, { k: "leaf", pane: "main" }]);
      }
    }

    // bottom: p2 sotto p3
    expect(movePane(p2, p3, "bottom", l)).toBe(true);
    expect(l.focus).toBe(p2);
    expect(panes(l)).toEqual([p3, p2, "main"]);
    expect(l.panes[p2]!.tabs).toEqual([{ k: "doc", doc: "b.md" }]);
    expect(l.panes["main"]!.tabs).toEqual([{ k: "doc", doc: "a.md" }]);
  });
});
