// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { Lifetime } from "../../../../ui/lifetime";
import { attachDrawPaper, type NightPaperTone, type PaperSource } from "./carta";

describe("editors/spatial/tools/editor/carta (Piano 8 T19)", () => {
  it("applica giorno/notte con data-carta e variabili CSSOM, segue onChange e si smonta con Lifetime", () => {
    const listeners = new Set<() => void>();
    let tone: NightPaperTone | null = null;
    const source: PaperSource = {
      isNight: () => tone,
      onChange: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };

    const root = document.createElement("div");
    const svgSource = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="currentColor"/></svg>';
    const life = new Lifetime();
    const onToneChange = vi.fn();

    const ctrl = attachDrawPaper({ root, source, lifetime: life, onToneChange });
    expect(root.dataset.carta).toBe("giorno");
    expect(root.style.getPropertyValue("--draw-paper")).toBe("");
    expect(ctrl.isNight()).toBe(false);
    expect(onToneChange).not.toHaveBeenCalled();

    // Passa a carta scura
    tone = { paper: [24, 28, 25], edge: "#343c36" };
    for (const fn of listeners) fn();
    expect(root.dataset.carta).toBe("notte");
    expect(root.style.getPropertyValue("--draw-paper")).toBe("rgb(24 28 25)");
    expect(root.style.getPropertyValue("--draw-paper-edge")).toBe("#343c36");
    expect(ctrl.isNight()).toBe(true);
    expect(onToneChange).toHaveBeenCalledTimes(1);
    expect(onToneChange).toHaveBeenLastCalledWith(true);

    // Il sorgente SVG resta identico byte per byte
    expect(svgSource).toBe('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="currentColor"/></svg>');

    // Torna a giorno
    tone = null;
    for (const fn of listeners) fn();
    expect(root.dataset.carta).toBe("giorno");
    expect(root.style.getPropertyValue("--draw-paper")).toBe("");
    expect(root.style.getPropertyValue("--draw-paper-edge")).toBe("");
    expect(onToneChange).toHaveBeenCalledTimes(2);
    expect(onToneChange).toHaveBeenLastCalledWith(false);

    // Smontaggio toglie l'ascoltatore
    life.close();
    expect(listeners.size).toBe(0);
  });

  it("senza sorgente PDF resta carta chiara senza errori", () => {
    const root = document.createElement("div");
    const life = new Lifetime();
    const ctrl = attachDrawPaper({ root, lifetime: life });
    expect(root.dataset.carta).toBe("giorno");
    expect(ctrl.isNight()).toBe(false);
    life.close();
  });
});
