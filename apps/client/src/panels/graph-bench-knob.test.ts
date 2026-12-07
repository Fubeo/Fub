// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { Lifetime } from "../ui/lifetime";
import { createKnobElement, knobFmt, knobPos, knobVal, wireKnobs, type KnobSpec } from "./graph-bench-knob";

describe("panels/graph-bench-knob (Piano 5 T11)", () => {
  it("calcola corse lineari, logaritmiche (strette al minimo), a potenza e rovesciate", () => {
    const logSpec: KnobSpec = { k: "temp", label: "Temperatura", min: 0.01, max: 1, step: 0.01, v: 0.1, def: 0.1, log: true };
    expect(knobPos(logSpec, 0.001)).toBe(0);
    expect(knobPos(logSpec, 0.1)).toBeCloseTo(0.5, 4);
    expect(knobVal(logSpec, 0.5)).toBeCloseTo(0.1, 2);

    const flipSpec: KnobSpec = { k: "damp", label: "Freno", min: 0, max: 1, step: 0.05, v: 0.25, def: 0.5, flip: true };
    expect(knobPos(flipSpec, 0.25)).toBeCloseTo(0.75, 4);
    expect(knobVal(flipSpec, 0.75)).toBeCloseTo(0.25, 4);

    expect(knobFmt({ fmt: undefined }, 125.4)).toBe("125");
    expect(knobFmt({ fmt: undefined }, 1.25)).toBe("1,25");
  });

  it("aggiorna --p, data-moved e torna al default col doppio clic", () => {
    const life = new Lifetime();
    const spec: KnobSpec = { k: "repulse", label: "Spinta", min: 0, max: 100, step: 5, v: 50, def: 50 };
    const box = document.createElement("div");
    const knob = createKnobElement(document, spec, life);
    box.append(knob);
    document.body.append(box);

    const onInput = vi.fn();
    const update = wireKnobs(box, (k) => (k === spec.k ? spec : undefined), onInput, life);

    const input = knob.querySelector<HTMLInputElement>("input")!;
    input.value = "800";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(onInput).toHaveBeenLastCalledWith("repulse", 80);
    expect(knob.hasAttribute("data-moved")).toBe(true);
    expect(knob.querySelector("output")?.textContent).toBe("80");

    knob.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(onInput).toHaveBeenLastCalledWith("repulse", 50);
    expect(knob.hasAttribute("data-moved")).toBe(false);

    update("repulse", 20);
    expect(knob.querySelector("output")?.textContent).toBe("20");
    expect(knob.hasAttribute("data-moved")).toBe(true);

    life.close();
    box.remove();
  });
});
