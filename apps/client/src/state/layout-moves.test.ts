import { describe, expect, it } from "vitest";
import { defaultLayout, openIn, panes, split } from "./layout";
import { movePane, movePaneOuter, swapPanes } from "./layout-moves";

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

  it("movePaneOuter posa un riquadro lungo l'intero lato esterno mantenendo fuoco e linguette", () => {
    const creaTreRiquadri = () => {
      const l = defaultLayout();
      openIn("main", "a.md", l);
      const b = split("main", "row", l)!;
      openIn(b, "b.md", l);
      const c = split(b, "col", l)!;
      openIn(c, "c.md", l);
      return { l, b, c };
    };

    // row(A, col(B, C)), C in basso -> col(row(A, B), C)
    {
      const { l, b, c } = creaTreRiquadri();
      expect(movePaneOuter(c, "bottom", l)).toBe(true);
      expect(l.tree).toEqual({
        k: "split",
        dir: "col",
        children: [
          {
            k: "split",
            dir: "row",
            children: [
              { k: "leaf", pane: "main" },
              { k: "leaf", pane: b },
            ],
          },
          { k: "leaf", pane: c },
        ],
      });
      expect(l.focus).toBe(c);
      expect(l.panes["main"]!.tabs).toEqual([{ k: "doc", doc: "a.md" }]);
      expect(l.panes[b]!.tabs).toEqual([{ k: "doc", doc: "b.md" }]);
      expect(l.panes[c]!.tabs).toEqual([{ k: "doc", doc: "c.md" }]);
    }

    // row(A, col(B, C)), C a sinistra -> row(C, A, B)
    {
      const { l, b, c } = creaTreRiquadri();
      expect(movePaneOuter(c, "left", l)).toBe(true);
      expect(l.tree).toEqual({
        k: "split",
        dir: "row",
        children: [
          { k: "leaf", pane: c },
          { k: "leaf", pane: "main" },
          { k: "leaf", pane: b },
        ],
      });
      expect(l.focus).toBe(c);
      expect(l.panes["main"]!.tabs).toEqual([{ k: "doc", doc: "a.md" }]);
      expect(l.panes[b]!.tabs).toEqual([{ k: "doc", doc: "b.md" }]);
      expect(l.panes[c]!.tabs).toEqual([{ k: "doc", doc: "c.md" }]);
    }

    // row(A, col(B, C)), B in alto -> col(B, row(A, C))
    {
      const { l, b, c } = creaTreRiquadri();
      expect(movePaneOuter(b, "top", l)).toBe(true);
      expect(l.tree).toEqual({
        k: "split",
        dir: "col",
        children: [
          { k: "leaf", pane: b },
          {
            k: "split",
            dir: "row",
            children: [
              { k: "leaf", pane: "main" },
              { k: "leaf", pane: c },
            ],
          },
        ],
      });
      expect(l.focus).toBe(b);
      expect(l.panes["main"]!.tabs).toEqual([{ k: "doc", doc: "a.md" }]);
      expect(l.panes[b]!.tabs).toEqual([{ k: "doc", doc: "b.md" }]);
      expect(l.panes[c]!.tabs).toEqual([{ k: "doc", doc: "c.md" }]);
    }
  });

  it("movePaneOuter con un riquadro solo o id assente torna false e non tocca l'albero", () => {
    const l = defaultLayout();
    openIn("main", "a.md", l);
    expect(movePaneOuter("main", "bottom", l)).toBe(false);
    expect(l.tree).toEqual({ k: "leaf", pane: "main" });
    expect(l.focus).toBe("main");
    expect(movePaneOuter("manca", "left", l)).toBe(false);
    expect(l.tree).toEqual({ k: "leaf", pane: "main" });
  });
});
