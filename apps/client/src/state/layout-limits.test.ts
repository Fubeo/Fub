// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { SettingEntry } from "../host/contract";
import { applyChromePrefs, CHROME_PANES_MAX_KEY } from "./chrome-prefs";
import { defaultLayout, openIn, panes, split } from "./layout";
import { canSplit, fitLayoutSizes, fitsSplit, minPaneHeight, minPaneWidth, PANE_GAP, PANE_MIN, PANE_MIN_H } from "./layout-limits";

function maxEntry(value: number): SettingEntry {
  return {
    spec: {
      key: CHROME_PANES_MAX_KEY,
      label: "Numero massimo di riquadri",
      description: "",
      group: "Interfaccia",
      scope: "machine",
      kind: { kind: "number", default: 4, min: 2, max: 8 },
      program_writable: false,
    },
    value,
    source: "machine",
  };
}

describe("layout-limits", () => {
  afterEach(() => {
    applyChromePrefs([maxEntry(4)]);
  });

  it("limita split al massimo di serie (4) e rispetta il limite configurato", () => {
    const l = defaultLayout();
    expect(canSplit(l)).toBe(true);
    expect(split("main", "row", l)).toBe("pane-2");
    expect(split("main", "row", l)).toBe("pane-3");
    expect(split("main", "row", l)).toBe("pane-4");
    expect(canSplit(l)).toBe(false);
    expect(split("main", "row", l)).toBeNull();
    expect(panes(l)).toHaveLength(4);

    applyChromePrefs([maxEntry(6)]);
    expect(canSplit(l)).toBe(true);
    expect(split("main", "row", l)).toBe("pane-5");
    expect(panes(l)).toHaveLength(5);
  });

  it("una disposizione salvata con più riquadri del limite resta intera quando il limite scende (D7)", () => {
    applyChromePrefs([maxEntry(6)]);
    const l = defaultLayout();
    openIn("main", "a.md", l);
    for (let i = 0; i < 4; i++) openIn(split("main", "row", l)!, `f${i}.md`, l);
    expect(panes(l)).toHaveLength(5);

    applyChromePrefs([maxEntry(2)]);
    // Nessun riquadro viene chiuso; solo le nuove divisioni sono fermate.
    expect(panes(l)).toHaveLength(5);
    expect(canSplit(l)).toBe(false);
    expect(split("main", "row", l)).toBeNull();
  });

  it("rispetta i minimi PANE_MIN e PANE_MIN_H su finestra stretta", () => {
    const l = defaultLayout();
    split("main", "row", l);
    expect(minPaneWidth(l.tree)).toBe(PANE_MIN * 2 + PANE_GAP);
    expect(minPaneHeight(l.tree)).toBe(PANE_MIN_H);
    expect(fitsSplit("row", 760, 800, l)).toBe(false);
    expect(fitsSplit("row", 1100, 800, l)).toBe(true);

    if (l.tree.k === "split") {
      l.tree.sizes = [0.1, 0.9];
      fitLayoutSizes(l.tree, 900, 800);
      const total = 900 - PANE_GAP;
      expect(l.tree.sizes[0]! * total).toBeGreaterThanOrEqual(PANE_MIN - 0.5);
      expect(l.tree.sizes[1]! * total).toBeGreaterThanOrEqual(PANE_MIN - 0.5);
    }
  });
});
