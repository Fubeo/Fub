// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { openWidthCard } from "./scheda-spessore";

describe("scheda dello spessore versione A (Piano 8 T11)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("chiusa, non lascia niente nella vita dell'editor, che dura molto di più", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const owner = openLifetime();
    const figlia = vi.spyOn(owner, "child");
    const card = openWidthCard({ anchor, widthPx: 4, unit: "px", zoom: 1, color: "#c0392b", mine: [4], onWidthChange: vi.fn(), onUnitChange: vi.fn(), onMineChange: vi.fn(), lifetime: owner });
    card.close();
    expect(figlia.mock.results.map((r) => (r.value as Lifetime).closed)).toEqual([true]);
    owner.close();
  });

  it("mostra numero, unità ciclabile, onda SVG allo zoom e i 6 spessori preferiti", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const onWidthChange = vi.fn();
    const onUnitChange = vi.fn();
    const onMineChange = vi.fn();

    const card = openWidthCard({
      anchor,
      widthPx: 4,
      unit: "px",
      zoom: 1.5,
      color: "#c0392b",
      mine: [1, 2, 4, 8, 16, 32],
      onWidthChange,
      onUnitChange,
      onMineChange,
    });

    const input = card.element.querySelector<HTMLInputElement>(".draw-spessore-num input")!;
    const unitBtn = card.element.querySelector<HTMLButtonElement>(".draw-spessore-num button")!;
    const wavePath = card.element.querySelector<SVGPathElement>(".draw-spessore-carta svg path")!;
    const mineBtns = Array.from(card.element.querySelectorAll<HTMLButtonElement>(".draw-spessore-voce"));

    expect(input.value).toBe("4");
    expect(unitBtn.textContent).toBe("px");
    expect(wavePath.getAttribute("stroke")).toBe("#c0392b");
    expect(Number(wavePath.getAttribute("stroke-width"))).toBeCloseTo(6);
    expect(mineBtns).toHaveLength(6);
    expect(mineBtns[2]!.getAttribute("aria-pressed")).toBe("true");

    // Cambia unità px -> mm
    unitBtn.click();
    expect(onUnitChange).toHaveBeenCalledWith("mm");
    expect(unitBtn.textContent).toBe("mm");

    // Frecce su/giù sul campo
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(onWidthChange).toHaveBeenCalled();

    // Rotella sulla carta
    const paper = card.element.querySelector<HTMLElement>(".draw-spessore-carta")!;
    const callsBefore = onWidthChange.mock.calls.length;
    paper.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true }));
    expect(onWidthChange.mock.calls.length).toBe(callsBefore + 1);

    // Clic su uno degli spessori preferiti
    mineBtns[4]!.click();
    expect(onWidthChange).toHaveBeenLastCalledWith(16);

    // Aggiornamento zoom live sull'onda
    card.syncZoom(2);
    expect(Number(wavePath.getAttribute("stroke-width"))).toBeCloseTo(32);

    card.close();
  });

  it("uscire dal campo o cambiare unità senza scrivere non arrotonda lo spessore", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const onWidthChange = vi.fn();
    const card = openWidthCard({ anchor, widthPx: 1, unit: "mm", zoom: 1, color: "#c0392b", mine: [1], onWidthChange, onUnitChange: vi.fn(), onMineChange: vi.fn() });
    const input = card.element.querySelector<HTMLInputElement>(".draw-spessore-num input")!;
    expect(input.value).toBe("0,26");
    input.dispatchEvent(new FocusEvent("blur"));
    card.element.querySelector<HTMLButtonElement>(".draw-spessore-num button")!.click();
    expect(onWidthChange).not.toHaveBeenCalled();
    expect(input.value).toBe("0,75");
    input.value = "1,5";
    input.dispatchEvent(new FocusEvent("blur"));
    expect(onWidthChange).toHaveBeenLastCalledWith(2);
    card.close();
  });
});
