// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createFilterPopover } from "./pop-filtro";
import type { FilterColumnDetail } from "../filtro";

const DETAIL: FilterColumnDetail = {
  header: "Citta",
  numeric: false,
  values: [
    { text: "Milano", shown: true, count: 3 },
    { text: "Roma", shown: true, count: 2 },
    { text: "Torino", shown: true, count: 1 },
  ],
  blanks: { shown: true, count: 1 },
};

describe("editors/grid/vassoio/pop-filtro (Piano 7 T48)", () => {
  it("raggruppa più clic veloci in un solo data.filterBy, gestisce mixed, ricerca, ordina, cancella e fatto", async () => {
    vi.useFakeTimers();
    try {
      const onSort = vi.fn();
      const onFilterBy = vi.fn();
      const onClose = vi.fn();

      const pop = createFilterPopover({
        doc: document,
        column: "B",
        detail: DETAIL,
        hasCriterion: false,
        debounceMs: 250,
        onSort,
        onFilterBy,
        onClose,
      });
      document.body.append(pop.element);

      const allBtn = pop.element.querySelector<HTMLButtonElement>("[data-all]")!;
      const clearBtn = pop.element.querySelector<HTMLButtonElement>('[data-x="clear"]')!;
      const okBtn = pop.element.querySelector<HTMLButtonElement>('[data-x="ok"]')!;
      const search = pop.element.querySelector<HTMLInputElement>("input.of-in")!;
      const rows = Array.from(pop.element.querySelectorAll<HTMLButtonElement>(".xl-fo:not([data-all])"));

      expect(rows).toHaveLength(4);
      expect(rows.every((r) => !r.hasAttribute("data-v"))).toBe(true);
      expect(allBtn.getAttribute("aria-checked")).toBe("true");
      expect(clearBtn.disabled).toBe(true);

      // Due clic veloci -> un solo data.filterBy dopo 250 ms
      rows[0]!.click(); // spegne Milano
      rows[3]!.click(); // spegne (Vuote)
      expect(allBtn.getAttribute("aria-checked")).toBe("mixed");
      expect(onFilterBy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(250);
      expect(onFilterBy).toHaveBeenCalledTimes(1);
      expect(onFilterBy).toHaveBeenLastCalledWith({
        column: "B",
        values: ["Roma", "Torino"],
        blanks: false,
      });
      expect(clearBtn.disabled).toBe(false);

      // Ricerca locale filtra solo la lista senza mandare comandi
      search.value = "rom";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      const filteredRows = pop.element.querySelectorAll(".xl-fo:not([data-all])");
      expect(filteredRows).toHaveLength(1);
      expect(onFilterBy).toHaveBeenCalledTimes(1);

      // Reset ricerca e clic su Cancella filtro
      search.value = "";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      clearBtn.click();
      expect(onFilterBy).toHaveBeenCalledTimes(2);
      expect(onFilterBy).toHaveBeenLastCalledWith({ column: "B", clear: true });

      // Clic con attesa e poi subito Fatto -> manda subito il comando in attesa e chiude
      const rowsAfter = Array.from(pop.element.querySelectorAll<HTMLButtonElement>(".xl-fo:not([data-all])"));
      rowsAfter[1]!.click(); // spegne Roma
      okBtn.click();
      expect(onFilterBy).toHaveBeenCalledTimes(3);
      expect(onFilterBy).toHaveBeenLastCalledWith({
        column: "B",
        values: ["Milano", "Torino"],
        blanks: true,
      });
      expect(onClose).toHaveBeenCalledTimes(1);

      pop.element.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("in sola lettura disabilita ordina, caselle e cancella e usa etichette numeriche quando numeric è vero", () => {
    const onSort = vi.fn();
    const onFilterBy = vi.fn();
    const onClose = vi.fn();

    const pop = createFilterPopover({
      doc: document,
      column: "C",
      detail: {
        header: "Importo",
        numeric: true,
        values: [{ text: "10", shown: true, count: 1 }],
      },
      hasCriterion: true,
      readOnly: true,
      onSort,
      onFilterBy,
      onClose,
    });

    const az = pop.element.querySelector<HTMLButtonElement>('[data-x="az"]')!;
    const clearBtn = pop.element.querySelector<HTMLButtonElement>('[data-x="clear"]')!;
    const box = pop.element.querySelector<HTMLButtonElement>(".xl-fo:not([data-all])")!;

    expect(az.textContent).toContain("più piccolo");
    expect(az.disabled).toBe(true);
    expect(clearBtn.disabled).toBe(true);
    expect(box.disabled).toBe(true);

    az.click();
    box.click();
    clearBtn.click();
    expect(onSort).not.toHaveBeenCalled();
    expect(onFilterBy).not.toHaveBeenCalled();

    pop.dispose();
  });
});
