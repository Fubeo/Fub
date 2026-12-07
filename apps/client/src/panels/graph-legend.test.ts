// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { openLifetime } from "../ui/lifetime";
import { createGraphLegend } from "./graph-legend";

describe("panels/graph-legend (Piano 5 T18)", () => {
  it("disegna gruppi con --c via CSSOM, gestisce aria-pressed, data-dim, filtra zeri e chiama onToggle", () => {
    const life = openLifetime();
    const onToggle = vi.fn();
    const legend = createGraphLegend(onToggle, life);
    document.body.append(legend.element);

    // Lista vuota o tutti zeri -> hidden
    legend.render(["Note", "Progetti"], [0, 0], null);
    expect(legend.element.hidden).toBe(true);

    // Gruppi con nodi: il gruppo 1 con 0 è omesso, radice vuota diventa "/"
    legend.render(["", "Vuoto", "Progetti"], [12, 0, 5], null);
    expect(legend.element.hidden).toBe(false);
    const btns = legend.element.querySelectorAll<HTMLButtonElement>("button[data-leg]");
    expect(btns).toHaveLength(2);
    expect(btns[0]!.dataset.leg).toBe("0");
    expect(btns[0]!.textContent).toContain("/");
    expect(btns[0]!.textContent).toContain("12");
    expect(btns[0]!.style.getPropertyValue("--c")).toContain("--g1");
    expect(btns[0]!.getAttribute("aria-pressed")).toBe("false");
    expect(btns[0]!.hasAttribute("data-dim")).toBe(false);

    // Clic chiama onToggle con l'indice reale del gruppo (2)
    btns[1]!.click();
    expect(onToggle).toHaveBeenCalledWith(2);

    // Isolamento su gruppo 2 -> aria-pressed=true su 2, data-dim su 0
    legend.render(["", "Vuoto", "Progetti"], [12, 0, 5], 2);
    const after = legend.element.querySelectorAll<HTMLButtonElement>("button[data-leg]");
    expect(after[0]!.getAttribute("aria-pressed")).toBe("false");
    expect(after[0]!.hasAttribute("data-dim")).toBe(true);
    expect(after[1]!.getAttribute("aria-pressed")).toBe("true");
    expect(after[1]!.hasAttribute("data-dim")).toBe(false);
    // Stessi gruppi e numeri: i pulsanti restano quelli, e il fuoco con loro.
    expect(after[1]).toBe(btns[1]);

    life.close();
    expect(document.body.contains(legend.element)).toBe(false);
  });
});
