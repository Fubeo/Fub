import { describe, expect, it, vi } from "vitest";
import { computeFreeBounds, type RectBox } from "../../kit/floating-bar/collision";
import type { DockSide } from "../../kit/floating-bar/types";
import {
  EXV_KEY_SHORTCUTS,
  EXV_METRICS,
  computeExvRoomBounds,
  createMemoryExvHost,
  resolveExvShortcut,
} from "./exv-host";

function rect(l: number, t: number, w: number, h: number): RectBox {
  return { left: l, top: t, right: l + w, bottom: t + h, width: w, height: h };
}

describe("editors/spatial/exv-host (T12)", () => {
  it("rispetta EXV_KEY_SHORTCUTS e ignora le scorciatoie mentre si scrive testo", () => {
    const host = createMemoryExvHost();
    expect(EXV_KEY_SHORTCUTS.r).toBe("rectangle");
    expect(resolveExvShortcut("r", host)).toBe(true);
    expect(host.tool()).toBe("rectangle");
    expect(resolveExvShortcut("q", host)).toBe(true);
    expect(host.toolLocked()).toBe(true);

    host.setEditingText(true);
    expect(resolveExvShortcut("e", host)).toBe(false);
    expect(host.tool()).toBe("rectangle");
  });

  it("clampa lo zoom in [0.1, 30], preserva colori personalizzati e gestisce undo/redo e isCard", () => {
    const listener = vi.fn();
    const cardHost = createMemoryExvHost({ isCard: true });
    cardHost.subscribe(listener);

    cardHost.setZoom(0.01);
    expect(cardHost.zoom()).toBe(EXV_METRICS.MIN);
    cardHost.setZoom(999);
    expect(cardHost.zoom()).toBe(EXV_METRICS.MAX);
    cardHost.setZoom(Number.NaN);
    expect(cardHost.zoom()).toBe(1);

    cardHost.toggleSplit();
    expect(cardHost.splitOpen()).toBe(false);

    cardHost.updateStyle({ stroke: "#123456", bg: "#abcdef", opacity: 150 });
    expect(cardHost.style().stroke).toBe("#123456");
    expect(cardHost.style().bg).toBe("#abcdef");
    expect(cardHost.style().opacity).toBe(100);
    expect(cardHost.canUndo()).toBe(true);

    cardHost.undo();
    expect(cardHost.style().stroke).toBe("#1e1e1e");
    expect(cardHost.canRedo()).toBe(true);
    cardHost.redo();
    expect(cardHost.style().stroke).toBe("#123456");
    expect(listener).toHaveBeenCalled();
  });

  it("computeExvRoomBounds riserva split, Libreria e dock sui 3 lati senza mai restituire dimensioni negative", () => {
    const container = rect(0, 0, 1280, 800);
    const sides: readonly DockSide[] = ["sinistra", "destra", "basso"];

    for (const side of sides) {
      const free = computeFreeBounds({
        editorRect: container,
        libOpen: true,
        dockVisible: true,
        dockSide: side,
        ribbonTopHeight: 72,
      });
      const fullRoom = computeExvRoomBounds(container, free, side, 300, false);
      const cardRoom = computeExvRoomBounds(container, free, side, 300, true);

      expect(fullRoom.width).toBeGreaterThan(0);
      expect(fullRoom.height).toBeGreaterThan(0);
      // In scheda compatta (isCard=true) lo split non viene riservato
      expect(cardRoom.left).toBeLessThan(fullRoom.left);
      // Con Libreria aperta (1280 >= 780) il bordo destro resta sempre prima dei 328 px
      expect(fullRoom.right).toBeLessThanOrEqual(1280 - 328);
    }
  });
});
