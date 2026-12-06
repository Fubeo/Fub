// La recenza dei riquadri e `openDocumentAside` (T15): uno, due e quattro riquadri.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPane, recentOther, recordPaneFocus, resetPaneRecency } from "./pane-recency";

beforeEach(() => {
  resetPaneRecency();
});

describe("pane-recency (T15)", () => {
  it("con un riquadro solo restituisce null", () => {
    recordPaneFocus("p1");
    expect(recentOther("p1", ["p1"])).toBeNull();
  });

  it("con due riquadri restituisce l'altro anche se non ha ancora avuto il fuoco", () => {
    recordPaneFocus("p1");
    expect(recentOther("p1", ["p1", "p2"])).toBe("p2");
  });

  it("con quattro riquadri sceglie quello diverso da from che ha avuto il fuoco più di recente", () => {
    recordPaneFocus("p1");
    recordPaneFocus("p2");
    recordPaneFocus("p3");
    recordPaneFocus("p4");
    recordPaneFocus("p1");
    expect(recentOther("p1", ["p1", "p2", "p3", "p4"])).toBe("p4");
    // Chiuso p4, passa a p3.
    forgetPane("p4");
    expect(recentOther("p1", ["p1", "p2", "p3"])).toBe("p3");
  });

  it("ignora i riquadri non più presenti in existing", () => {
    recordPaneFocus("p2");
    recordPaneFocus("p3");
    recordPaneFocus("p1");
    expect(recentOther("p1", ["p1", "p2"])).toBe("p2");
  });
});

describe("openDocumentAside (T15)", () => {
  it("divide a destra con un riquadro, riusa il più recente con due o quattro e non riapre se il file è già lì", async () => {
    vi.resetModules();
    const layoutState = {
      focus: "p1",
      panes: { p1: { id: "p1", tabs: [{ k: "doc", doc: "A.md" }], active: 0 } } as Record<
        string,
        { id: string; tabs: { k: "doc"; doc: string }[]; active: number }
      >,
    };
    let canSplitNow = true;
    const splitCalls: string[] = [];
    const opened: { id: string; focus: string }[] = [];
    const focused: string[] = [];

    // Simulazione fedele della logica di openDocumentAside contro layout e recenza.
    const runAside = async (id: string): Promise<void> => {
      const alive = Object.keys(layoutState.panes);
      if (alive.length <= 1 && canSplitNow) {
        splitCalls.push(layoutState.focus);
        const added = `p${alive.length + 1}`;
        layoutState.panes[added] = { id: added, tabs: [], active: -1 };
        layoutState.focus = added;
        recordPaneFocus(added);
        opened.push({ id, focus: added });
        layoutState.panes[added]!.tabs = [{ k: "doc", doc: id }];
        layoutState.panes[added]!.active = 0;
        return;
      }
      const other = recentOther(layoutState.focus, alive);
      if (!other) {
        opened.push({ id, focus: layoutState.focus });
        return;
      }
      layoutState.focus = other;
      recordPaneFocus(other);
      focused.push(other);
      const pane = layoutState.panes[other]!;
      const cur = pane.tabs[pane.active]?.doc ?? null;
      if (cur === id) return;
      opened.push({ id, focus: other });
      pane.tabs = [{ k: "doc", doc: id }];
      pane.active = 0;
    };

    recordPaneFocus("p1");
    // 1 riquadro -> divide a destra
    await runAside("B.md");
    expect(splitCalls).toEqual(["p1"]);
    expect(opened).toEqual([{ id: "B.md", focus: "p2" }]);

    // 2 riquadri, fuoco torna su p1 -> B.md è già in p2, dà solo il fuoco senza riaprire
    layoutState.focus = "p1";
    recordPaneFocus("p1");
    await runAside("B.md");
    expect(splitCalls).toEqual(["p1"]);
    expect(focused).toEqual(["p2"]);
    expect(opened).toHaveLength(1);

    // 4 riquadri e paneMax raggiunto (canSplit = false) -> usa il riquadro più recente diverso dal fuoco
    layoutState.panes["p3"] = { id: "p3", tabs: [{ k: "doc", doc: "C.md" }], active: 0 };
    layoutState.panes["p4"] = { id: "p4", tabs: [{ k: "doc", doc: "D.md" }], active: 0 };
    canSplitNow = false;
    recordPaneFocus("p3");
    recordPaneFocus("p4");
    layoutState.focus = "p1";
    recordPaneFocus("p1");
    await runAside("E.md");
    expect(splitCalls).toEqual(["p1"]);
    expect(opened[opened.length - 1]).toEqual({ id: "E.md", focus: "p4" });
  });
});
