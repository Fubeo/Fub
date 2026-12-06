// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { selectionBarPlace } from "./chrome/selection-bar";
import { mountCanvasFloatingBar, type CanvasBarToolId, type CanvasEngineBarPort } from "./floating-bar-canvas";
import type { FloatingBarInsets } from "../../kit/floating-bar/types";

function mockCanvasEngine(): CanvasEngineBarPort & { trigger(): void; added: string[] } {
  let currentTool: CanvasBarToolId = "select";
  const listeners = new Set<() => void>();
  const added: string[] = [];
  return {
    added,
    tool: () => currentTool,
    setTool: (next) => {
      currentTool = next;
      for (const fn of listeners) fn();
    },
    canEdit: () => true,
    canUndo: () => true,
    canRedo: () => false,
    undo: vi.fn(),
    redo: vi.fn(),
    fit: vi.fn(),
    add: (kind) => added.push(kind),
    activeColor: () => "#0072b2",
    openStylePop: vi.fn(),
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    trigger: () => {
      for (const fn of listeners) fn();
    },
  };
}

describe("editors/canvas/floating-bar-canvas & selectionBarPlace (Piano 9 T19)", () => {
  it("monta scheda Lavagna con 3 moduli, dock preferiti, pastiglia stile, rispetta isWritingCard e propaga insets al navigatore", () => {
    const el = document.createElement("div");
    const bar = document.createElement("div");
    const dock = document.createElement("div");
    const stage = document.createElement("div");
    const nav = document.createElement("div");
    const insp = document.createElement("aside");
    el.append(bar, stage, dock, nav, insp);
    document.body.append(el);

    const engine = mockCanvasEngine();
    let writing = false;
    let lastInsets: FloatingBarInsets | null = null;
    const life = openLifetime();

    const fb = mountCanvasFloatingBar(
      {
        el,
        bar,
        dock,
        stage,
        isActive: () => true,
        isWritingCard: () => writing,
        engine,
        inspectorEl: () => insp,
        navigatorEl: () => nav,
        onInsetsChange: (ins) => {
          lastInsets = ins;
        },
      },
      life,
    );

    expect(lastInsets).not.toBeNull();
    expect(stage.style.getPropertyValue("--fb-inset-top")).not.toBe("");
    expect(nav.style.getPropertyValue("--fb-inset-right")).not.toBe("");

    // Pastiglia stile nel dock con colore attivo via CSSOM.
    const styleBtn = dock.querySelector<HTMLButtonElement>(".fb7-fav-style");
    expect(styleBtn?.style.getPropertyValue("--c")).toBe("#0072b2");

    // Tasto T seleziona strumento testo fuori dalla scrittura, ma viene ignorato mentre isWritingCard === true.
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "t", bubbles: true }));
    expect(engine.tool()).toBe("text");
    writing = true;
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "h", bubbles: true }));
    expect(engine.tool()).toBe("text");

    fb.destroy();
    life.close();
    el.remove();
  });

  it("selectionBarPlace rimane strettamente dentro FreeStageBounds quando sono presenti insets di barra, dock e Libreria", () => {
    const insets: FloatingBarInsets = { top: 96, right: 392, bottom: 72, left: 64 };
    const placed = selectionBarPlace(
      { left: 70, top: 80, right: 200, bottom: 160 },
      { width: 220, height: 36 },
      { width: 1200, height: 800 },
      insets,
    );
    expect(placed).not.toBeNull();
    expect(placed!.left).toBeGreaterThanOrEqual(insets.left);
    expect(placed!.top).toBeGreaterThanOrEqual(insets.top);
    expect(placed!.left + 220).toBeLessThanOrEqual(1200 - insets.right);
    expect(placed!.top + 36).toBeLessThanOrEqual(800 - insets.bottom);
  });
});
