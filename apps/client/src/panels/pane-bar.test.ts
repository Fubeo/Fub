// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../ui/lifetime";
import { createPaneBar, findPaneScroller } from "./pane-bar";

function box(top: number, height: number): DOMRect {
  return {
    left: 0,
    top,
    width: 10,
    height,
    right: 10,
    bottom: top + height,
    x: 0,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

describe("createPaneBar", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("resta nascosta senza scroller o quando il foglio non supera la finestra", () => {
    const life = openLifetime();
    const pane = document.createElement("section");
    const scroller = document.createElement("div");
    pane.append(scroller);
    document.body.append(pane);

    const bar = createPaneBar(pane, life);
    expect(bar.element.hidden).toBe(true);

    // Superficie senza scroller (es. tela o disegno).
    bar.bind(null);
    expect(bar.element.hidden).toBe(true);

    // Foglio più corto della finestra: scrollHeight === clientHeight.
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 400 });
    bar.bind(scroller);
    expect(bar.element.hidden).toBe(true);
    expect(scroller.dataset.paneBarHost).toBe("");

    life.close();
    expect(scroller.dataset.paneBarHost).toBeUndefined();
  });

  it("mostra la barra, aggiorna data-live allo scorrimento e trascina scrollTop con data-drag", () => {
    vi.useFakeTimers();
    const life = openLifetime();
    const pane = document.createElement("section");
    const scroller = document.createElement("div");
    pane.append(scroller);
    document.body.append(pane);

    vi.spyOn(pane, "getBoundingClientRect").mockReturnValue(box(0, 500));
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(box(30, 400));
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 1600 });
    scroller.scrollTop = 0;

    const bar = createPaneBar(pane, life);
    bar.bind(scroller);
    expect(bar.element.hidden).toBe(false);
    expect(bar.element.style.top).toBe("34px");
    expect(bar.element.style.height).toBe("392px");
    const thumb = bar.element.querySelector<HTMLElement>("i")!;
    expect(thumb.style.height).toBe("98px");

    // Scorrimento: accende data-live e lo spegne dopo 900 ms.
    scroller.scrollTop = 600;
    scroller.dispatchEvent(new Event("scroll"));
    expect(bar.element.dataset.live).toBe("");
    vi.advanceTimersByTime(950);
    expect(bar.element.dataset.live).toBeUndefined();

    // Trascinamento sulla tacca: aggiorna scrollTop e accende/spegne data-drag.
    vi.spyOn(bar.element, "getBoundingClientRect").mockReturnValue(box(34, 392));
    vi.spyOn(thumb, "getBoundingClientRect").mockReturnValue(box(34, 98));
    thumb.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientY: 50, pointerId: 1, bubbles: true }));
    expect(bar.element.dataset.drag).toBe("");
    bar.element.dispatchEvent(new PointerEvent("pointermove", { clientY: 197, pointerId: 1, bubbles: true }));
    expect(scroller.scrollTop).toBeGreaterThan(550);
    bar.element.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
    expect(bar.element.dataset.drag).toBeUndefined();

    life.close();
  });

  it("findPaneScroller restituisce null su tela e disegno e trova .cm-scroller sul testo", () => {
    const content = document.createElement("div");
    const canvas = document.createElement("div");
    canvas.className = "canvas-surface";
    content.append(canvas);
    expect(findPaneScroller(content)).toBeNull();

    content.innerHTML = "";
    const cm = document.createElement("div");
    cm.className = "cm-scroller";
    content.append(cm);
    expect(findPaneScroller(content)).toBe(cm);
  });
});
