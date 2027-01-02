// @vitest-environment happy-dom
// Il filtro della colonna nella griglia: i pulsanti nelle intestazioni del
// rettangolo del filtro, il riquadro che si apre col clic o con Alt+freccia
// giù, la richiesta del filtro e lo stato che si rilegge dopo le modifiche.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ColumnFilterRequest } from "./engine-filtro";
import { settle, workbookHost, workbookMounted } from "./test-support";

afterEach(() => {
  document.body.replaceChildren();
});

/// Il filtro su A1:C10 della prima pagina, con la colonna B filtrata.
const FILTERED = { range: "A1:C10", active: ["B"], rows: { shown: 3, total: 9 } };

async function mounted(answer: unknown = FILTERED) {
  const grid = workbookHost({ filter: () => answer });
  const requests: ColumnFilterRequest[] = [];
  const onFilter = vi.fn();
  const mount = await workbookMounted(grid, "", undefined, { onColumnFilter: (request) => requests.push(request), onFilter });
  await settle();
  const button = (column: number) => mount.cell(0, column)?.querySelector<HTMLButtonElement>(":scope > .grid-filter-button") ?? null;
  return { ...mount, grid, requests, onFilter, button };
}

describe("il filtro della colonna", () => {
  it("un comando che porta su un altro foglio porta anche il suo filtro", async () => {
    const grid = workbookHost({
      filter: ({ sheet }) => (sheet === "s1" ? FILTERED : { range: "D1:D4", active: [], rows: { shown: 3, total: 3 } }),
    });
    const other = "s2";
    const was = grid.host.gridBytesCommand!;
    Object.assign(grid.host, {
      gridBytesCommand: async (...args: Parameters<typeof was>) => {
        const outcome = await was(...args);
        return args[2].command.id === "home.italic" ? { ...outcome, selection: { sheet: other, selection: "A1", active: "A1" } } : outcome;
      },
    });
    const { engine, cell } = await workbookMounted(grid, "", undefined, { onColumnFilter: () => {}, onFilter: () => {} });
    await settle();
    expect(engine.filteredRows()).toEqual({ shown: 3, total: 9 });
    await engine.run("home.italic");
    await settle();
    expect(engine.activeSheetId()).toBe(other);
    expect(engine.filteredRows()).toBeNull();
    expect(engine.filtering()).toBe(true);
    expect(cell(0, 3)?.querySelector(".grid-filter-button")).not.toBeNull();
    expect(cell(0, 1)?.querySelector(".grid-filter-button")).toBeNull();
    engine.destroy();
  });

  it("mette un pulsante in ogni intestazione del filtro, pieno sulla colonna filtrata", async () => {
    const { engine, grid, button, onFilter, cell } = await mounted();
    expect(grid.calls).toContain("filtro {}");
    expect(onFilter).toHaveBeenCalled();
    expect([0, 1, 2].map((column) => button(column) !== null)).toEqual([true, true, true]);
    expect(button(3)).toBeNull();
    // Fuori dalla prima riga del rettangolo nessun pulsante.
    expect(cell(1, 1)?.querySelector(".grid-filter-button")).toBeNull();
    expect(button(0)!.hasAttribute("data-on")).toBe(false);
    expect(button(1)!.hasAttribute("data-on")).toBe(true);
    expect(button(1)!.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button(1)!.getAttribute("aria-expanded")).toBe("false");
    expect(button(1)!.tabIndex).toBe(-1);
    expect(button(1)!.getAttribute("aria-label")).toMatch(/B/);
    // Misure del simulatore (`xlPaintFilter`): 14 px, 4 px dal bordo.
    expect(button(1)!.style.width).toBe("14px");
    expect(button(1)!.style.right).toBe("4px");
    expect(engine.filtering()).toBe(true);
    expect(engine.filteredRows()).toEqual({ shown: 3, total: 9 });
    engine.destroy();
  });

  it("un clic sul pulsante sceglie l'intestazione e apre il riquadro; chiuso, lo stesso clic non lo riapre", async () => {
    const { engine, button, requests } = await mounted();
    button(1)!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
    await settle();
    expect(requests.map((request) => request.column)).toEqual(["B"]);
    expect(engine.selectionRefs().active).toBe("B1");
    expect(button(1)!.getAttribute("aria-expanded")).toBe("true");

    // La pressione fuori chiude il riquadro prima di arrivare alla griglia.
    engine.columnFilterClosed("B");
    button(1)!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
    await settle();
    expect(requests).toHaveLength(1);
    expect(button(1)!.getAttribute("aria-expanded")).toBe("false");

    // Più tardi lo stesso pulsante lo riapre.
    await new Promise((resolve) => setTimeout(resolve, 0));
    button(1)!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
    await settle();
    expect(requests).toHaveLength(2);
    engine.destroy();
  });

  it("Alt+freccia giù sull'intestazione apre il riquadro; fuori dal filtro no", async () => {
    const { engine, viewport, go, requests } = await mounted();
    go(1, 1);
    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    expect(requests).toHaveLength(0);
    go(0, 2);
    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    await settle();
    expect(requests.map((request) => request.column)).toEqual(["C"]);
    // La voce del vassoio apre la colonna della cella attiva, se sta nel filtro.
    go(4, 0);
    expect(engine.openActiveFilter()).toBe(true);
    go(20, 0);
    expect(engine.openActiveFilter()).toBe(false);
    expect(requests.map((request) => request.column)).toEqual(["C", "A"]);
    engine.destroy();
  });

  it("filtrare manda un data.filterBy e rilegge lo stato", async () => {
    const { engine, grid } = await mounted();
    const before = grid.calls.filter((call) => call.startsWith("filtro")).length;
    engine.filterColumn("B", { values: ["Roma"], blanks: false });
    await settle();
    const sent = grid.given.find((request) => request.command.id === "data.filterBy");
    expect(sent && JSON.parse(sent.command.params)).toEqual({ column: "B", values: ["Roma"], blanks: false });
    expect(grid.calls.filter((call) => call.startsWith("filtro")).length).toBeGreaterThan(before);
    engine.destroy();
  });

  it("se il filtro nasconde la cella attiva, la selezione va sull'intestazione della colonna", async () => {
    let hidden = false;
    const grid = workbookHost({
      filter: () => FILTERED,
      window: (window) => {
        if (hidden) (window as { rows: unknown }).rows = window.rows.map((row) => (row.index === 4 ? { ...row, hidden: true } : row));
      },
    });
    const { engine, go } = await workbookMounted(grid, "", undefined, { onColumnFilter: () => {} });
    await settle();
    go(4, 0);
    hidden = true;
    engine.filterColumn("B", { values: ["Roma"], blanks: false });
    await settle();
    await settle();
    expect(engine.selectionRefs().active).toBe("B1");
    engine.destroy();
  });

  it("con due filtri dati di seguito vale anche il secondo: è lui a nascondere la cella attiva", async () => {
    const grid = workbookHost({
      filter: () => FILTERED,
      window: (window) => {
        if (grid.given.length < 2) return;
        (window as { rows: unknown }).rows = window.rows.map((row) => (row.index === 4 ? { ...row, hidden: true } : row));
      },
    });
    const { engine, go } = await workbookMounted(grid, "", undefined, { onColumnFilter: () => {} });
    await settle();
    go(4, 0);
    engine.filterColumn("B", { values: ["Milano"], blanks: false });
    engine.filterColumn("B", { values: ["Roma"], blanks: false });
    await settle();
    await settle();
    expect(grid.given.map((request) => request.command.id)).toEqual(["data.filterBy", "data.filterBy"]);
    expect(engine.selectionRefs().active).toBe("B1");
    engine.destroy();
  });

  it("senza filtro nessun pulsante; senza il riquadro (la scheda) lo stato non si legge", async () => {
    const plain = await mounted({ range: null, active: [], rows: null });
    expect(plain.button(0)).toBeNull();
    expect(plain.engine.filtering()).toBe(false);
    plain.engine.destroy();
    document.body.replaceChildren();

    const grid = workbookHost({ filter: () => FILTERED });
    const { engine, cell } = await workbookMounted(grid);
    await settle();
    expect(grid.calls.some((call) => call.startsWith("filtro"))).toBe(false);
    expect(cell(0, 1)?.querySelector(".grid-filter-button")).toBeNull();
    engine.destroy();
  });
});
