import { describe, expect, it, vi } from "vitest";
import {
  colIndexToLetters,
  createFilterStateStore,
  lettersToColIndex,
  parseFilterRange,
  shouldRefreshFilterAfterCommand,
  type FilterStateResponse,
} from "./filtro";

describe("editors/grid/filtro (Piano 7 T48)", () => {
  it("converte lettere e rettangoli e riconosce i soli comandi che rileggono il filtro", () => {
    expect(lettersToColIndex("A")).toBe(0);
    expect(lettersToColIndex("B")).toBe(1);
    expect(lettersToColIndex("AA")).toBe(26);
    expect(colIndexToLetters(0)).toBe("A");
    expect(colIndexToLetters(26)).toBe("AA");

    expect(parseFilterRange("A1:C10")).toEqual({ r1: 0, c1: 0, r2: 9, c2: 2 });
    expect(parseFilterRange("$B$4:$E$20")).toEqual({ r1: 3, c1: 1, r2: 19, c2: 4 });
    expect(parseFilterRange(null)).toBeNull();

    expect(shouldRefreshFilterAfterCommand("data.filter")).toBe(true);
    expect(shouldRefreshFilterAfterCommand("data.filterBy")).toBe(true);
    expect(shouldRefreshFilterAfterCommand("data.sortAscending")).toBe(true);
    expect(shouldRefreshFilterAfterCommand("edit.undo")).toBe(true);
    expect(shouldRefreshFilterAfterCommand("edit.redo")).toBe(true);
    expect(shouldRefreshFilterAfterCommand("range.setValues")).toBe(true);
    expect(shouldRefreshFilterAfterCommand("format.bold")).toBe(false);
    expect(shouldRefreshFilterAfterCommand("view.zoom")).toBe(false);
  });

  it("scarta le risposte vecchie fuori ordine e aggiorna ascoltatori e stato colonne", async () => {
    let resolveFirst!: (v: FilterStateResponse) => void;
    let resolveSecond!: (v: FilterStateResponse) => void;
    let call = 0;

    const readState = vi.fn(
      () =>
        new Promise<FilterStateResponse>((resolve) => {
          call += 1;
          if (call === 1) resolveFirst = resolve;
          else resolveSecond = resolve;
        }),
    );

    const store = createFilterStateStore({ readState });
    const changes: (string | null)[] = [];
    store.onChange((s) => changes.push(s.range));

    const p1 = store.refresh();
    const p2 = store.refresh();

    // La seconda risposta arriva prima della prima
    resolveSecond({ range: "A1:C10", active: ["B"], rows: { shown: 3, total: 9 } });
    const r2 = await p2;
    expect(r2?.range).toBe("A1:C10");
    expect(store.isColumnFiltered("B")).toBe(true);
    expect(store.isColumnFiltered("A")).toBe(false);
    expect(store.containsCell(0, 1)).toBe(true);
    expect(store.containsCell(12, 1)).toBe(false);

    // La prima risposta arriva dopo e viene scartata
    resolveFirst({ range: "A1:A2", active: [], rows: { shown: 1, total: 1 } });
    const r1 = await p1;
    expect(r1).toBeNull();
    expect(store.snapshot().range).toBe("A1:C10");
    expect(changes).toEqual(["A1:C10"]);
  });
});
