// @vitest-environment happy-dom
// Il riquadro dello zoom del foglio (`zoom.ts`).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { openGridZoom, type ZoomEngine } from "./zoom";

describe("il riquadro dello zoom del foglio", () => {
  let life: Lifetime;
  let anchor: HTMLButtonElement;
  let percent: number;
  let calls: unknown[][];
  let engine: ZoomEngine;

  const range = () => document.querySelector<HTMLInputElement>(".of-zoom input[type=range]")!;
  const slide = (value: number) => {
    range().value = String(value);
    range().dispatchEvent(new Event("input", { bubbles: true }));
  };

  beforeEach(() => {
    life = openLifetime();
    anchor = document.createElement("button");
    document.body.append(anchor);
    percent = 100;
    calls = [];
    const note = (name: string) => (...args: unknown[]) => { calls.push([name, ...args]); };
    engine = {
      zoomPercent: () => percent,
      previewZoom: (next) => {
        calls.push(["preview", next]);
        if (next !== null) percent = next;
      },
      commitZoom: note("commit"),
      zoomTo: note("to"),
      zoom100: note("100"),
      zoomSelection: note("selection"),
      focus: note("focus"),
    };
  });
  afterEach(() => {
    life.close();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("il cursore muove l'anteprima, e il rilascio scrive una volta", () => {
    openGridZoom(anchor, engine, life);
    slide(700);
    slide(1000);
    expect(calls.map(([name]) => name)).toEqual(["preview", "preview"]);
    expect(percent).toBeCloseTo(200);
    range().dispatchEvent(new Event("change", { bubbles: true }));
    window.dispatchEvent(new Event("pointerup"));
    expect(calls.filter(([name]) => name === "commit")).toHaveLength(1);
  });

  it("il rilascio a riquadro chiuso scrive lo stesso", () => {
    const box = openGridZoom(anchor, engine, life)!;
    slide(700);
    box.element.remove();
    window.dispatchEvent(new Event("pointerup"));
    window.dispatchEvent(new Event("pointerup"));
    expect(calls.filter(([name]) => name === "commit")).toHaveLength(1);
  });

  it("uno zoom fuori dal cursore si dice com'è, col cursore al bordo", () => {
    percent = 10;
    openGridZoom(anchor, engine, life);
    expect(range().value).toBe("0");
    expect(range().getAttribute("aria-valuetext")).toBe("10 %");
    expect(calls).toEqual([]);
  });

  it("una tacca, 100% e Zoom selezione chiedono i loro comandi al motore", () => {
    openGridZoom(anchor, engine, life);
    document.querySelector<HTMLButtonElement>('[data-zto="150"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-zx="100"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-zx="sel"]')!.click();
    expect(calls).toEqual([["to", 150], ["100"], ["selection"], ["focus"]]);
  });

  it("chiuso il foglio, un rilascio che arriva dopo non scrive", () => {
    openGridZoom(anchor, engine, life);
    slide(700);
    life.close();
    window.dispatchEvent(new Event("pointerup"));
    expect(calls.map(([name]) => name)).toEqual(["preview"]);
  });
});
