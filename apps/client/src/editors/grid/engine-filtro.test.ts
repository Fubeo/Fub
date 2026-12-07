// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createFilterButtonsLayer } from "./engine-filtro";
import { parseFilterRange } from "./filtro";

describe("editors/grid/engine-filtro (Piano 7 T48)", () => {
  it("disegna i pulsanti solo sulle intestazioni visibili, scala con lo zoom e aggiorna data-on e aria-expanded", () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    const onActivate = vi.fn();
    const ctrl = createFilterButtonsLayer();

    const state = {
      range: "A1:C10",
      bounds: parseFilterRange("A1:C10"),
      active: ["B"],
      rows: { shown: 3, total: 9 },
    };

    ctrl.render({
      layer,
      state,
      zoom: 2,
      openColumn: "B",
      // Colonna C fuori vista (null): nessun pulsante disegnato
      cellBox: (_row, col) => (col === 2 ? null : { left: col * 100, top: 20, width: 100, height: 40 }),
      headerText: (_row, col) => (col === 1 ? "Citta" : ""),
      onActivate,
    });

    const btns = Array.from(layer.querySelectorAll<HTMLButtonElement>("button.grid-filter-button"));
    expect(btns).toHaveLength(2);

    const btnA = ctrl.buttonFor("A")!;
    const btnB = ctrl.buttonFor("B")!;
    expect(ctrl.buttonFor("C")).toBeNull();

    expect(btnA.hasAttribute("data-on")).toBe(false);
    expect(btnA.getAttribute("aria-expanded")).toBe("false");
    expect(btnB.hasAttribute("data-on")).toBe(true);
    expect(btnB.getAttribute("aria-expanded")).toBe("true");
    expect(btnB.getAttribute("aria-label")).toContain("Citta");
    // Zoom 2x: 14*2 = 28px
    expect(Number.parseFloat(btnB.style.width)).toBe(28);
    expect(Number.parseFloat(btnB.style.height)).toBe(28);

    btnB.click();
    expect(onActivate).toHaveBeenCalledWith("B", btnB);

    // Filtro spento: tutti i pulsanti spariscono
    ctrl.render({
      layer,
      state: { range: null, bounds: null, active: [], rows: null },
      zoom: 1,
      openColumn: null,
      cellBox: () => null,
      onActivate,
    });
    expect(layer.querySelectorAll("button.grid-filter-button")).toHaveLength(0);

    layer.remove();
  });
});
