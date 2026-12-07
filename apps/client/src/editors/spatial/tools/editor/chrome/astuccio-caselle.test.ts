import { describe, expect, it } from "vitest";
import { PINNED_MAX, type PinnedToolsPrefs } from "../../../preferences";
import { toolsFor } from "../../registry";
import { resolveDockSlots, SIMPLE_DOCK_SLOTS, togglePinnedTool } from "./astuccio-caselle";

describe("astuccio-caselle (Piano 8 T9)", () => {
  const simpleTools = toolsFor("simple", "vector");
  const emptyPins: PinnedToolsPrefs = { simple: [], full: [], keep: false };

  it("risolve tutte le famiglie del Semplice e ricorda l'ultimo strumento per casella", () => {
    const res = resolveDockSlots({
      workspace: "simple",
      offered: simpleTools,
      currentBySlot: { shape: "star", line: "arrow", pen: "highlighter" },
      pinned: emptyPins,
    });
    expect(SIMPLE_DOCK_SLOTS.length).toBeGreaterThan(5);
    const slots = res.entries.filter((e): e is Exclude<typeof e, "|"> => e !== "|");
    expect(slots.map((s) => s.slot)).toEqual(["select", "hand", "shape", "line", "pen", "eraser", "text", "drop"]);
    expect(slots.find((s) => s.slot === "shape")?.activeId).toBe("star");
    expect(slots.find((s) => s.slot === "line")?.activeId).toBe("arrow");
    expect(slots.find((s) => s.slot === "pen")?.activeId).toBe("highlighter");
  });

  it("filtra i fissati non offerti nello spazio senza perderli nelle preferenze", () => {
    const prefs: PinnedToolsPrefs = {
      simple: ["star", "nonEsiste", "arrow"],
      full: ["motore:pen"],
      keep: false,
    };
    const resSimple = resolveDockSlots({ workspace: "simple", offered: simpleTools, pinned: prefs });
    expect(resSimple.pinned).toEqual(["star", "arrow"]);

    const resFullOff = resolveDockSlots({
      workspace: "full",
      offered: toolsFor("full", "vector"),
      pinned: prefs,
      engineReady: false,
    });
    expect(resFullOff.pinned).toEqual([]);
  });

  it("togglePinnedTool aggiunge, rimuove e tiene al massimo 6 fissati scartando il più vecchio", () => {
    let prefs: PinnedToolsPrefs = { simple: [], full: [], keep: false };
    const ids = ["a", "b", "c", "d", "e", "f", "g"];
    for (const id of ids) {
      prefs = togglePinnedTool(prefs, "simple", id);
    }
    expect(prefs.simple).toHaveLength(PINNED_MAX);
    expect(prefs.simple).toEqual(["b", "c", "d", "e", "f", "g"]);

    prefs = togglePinnedTool(prefs, "simple", "d");
    expect(prefs.simple).toEqual(["b", "c", "e", "f", "g"]);
  });
});
