// @vitest-environment happy-dom
// Ctrl+frecce e Ctrl+Fine oltre le celle lette: dove finiscono i dati lo dice
// il motore, che ha il foglio intero, non la finestra che la griglia ha letto.
import { afterEach, describe, expect, it } from "vitest";
import type { GridCommand } from "../../host/contract";
import { settle, workbookHost, workbookMounted } from "./test-support";

afterEach(() => {
  document.body.replaceChildren();
});

/// Una cartella di cui la griglia ha letto le prime quattro righe soltanto.
async function shortRead(landing?: (command: GridCommand) => { selection: string; active: string }, drop: readonly string[] = []) {
  const asked: GridCommand[] = [];
  const grid = workbookHost({
    drop,
    window: (window) => {
      window.rows = window.rows.slice(0, 4);
      window.cells = window.cells.filter((cell) => window.rows.some((row) => row.id === cell.key.row));
    },
    landing: landing && ((command) => {
      asked.push(command);
      return landing(command);
    }),
  });
  const mounted = await workbookMounted(grid);
  const key = (name: string, init: KeyboardEventInit = {}) =>
    mounted.viewport.dispatchEvent(new KeyboardEvent("keydown", { key: name, ctrlKey: true, bubbles: true, cancelable: true, ...init }));
  return { ...mounted, asked, key };
}

describe("i salti oltre le celle lette", () => {
  it("Ctrl+Giù chiede al motore dove finiscono i dati", async () => {
    const { engine, asked, key } = await shortRead(() => ({ selection: "A90", active: "A90" }));
    key("ArrowDown");
    await settle();
    expect(asked.map((command) => [command.id, JSON.parse(command.params), command.active])).toEqual([
      ["selection.move", { dr: 1, dc: 0, extend: false, jump: true }, "A1"],
    ]);
    expect(engine.selection()).toEqual({ anchor: { row: 89, column: 0 }, focus: { row: 89, column: 0 } });
    engine.destroy();
  });

  it("con Maiusc allarga dalla cella attiva, in giù e in su", async () => {
    const { engine, key, go } = await shortRead((command) =>
      JSON.parse(command.params).dr > 0 ? { selection: "B3:B90", active: "B3" } : { selection: "B1:B3", active: "B3" });
    go(2, 1);
    key("ArrowDown", { shiftKey: true });
    await settle();
    expect(engine.selection()).toEqual({ anchor: { row: 2, column: 1 }, focus: { row: 89, column: 1 } });
    key("ArrowUp", { shiftKey: true });
    await settle();
    expect(engine.selection()).toEqual({ anchor: { row: 2, column: 1 }, focus: { row: 0, column: 1 } });
    engine.destroy();
  });

  it("Ctrl+Fine va all'ultima cella con dati, non all'ultima della griglia", async () => {
    const { engine, asked, key } = await shortRead(() => ({ selection: "C10", active: "C10" }));
    key("End");
    await settle();
    expect(asked.map((command) => [command.id, command.params])).toEqual([["edit.goToSpecial", '{"kind":"lastCell"}']]);
    expect(engine.selection().focus).toEqual({ row: 9, column: 2 });
    engine.destroy();
  });

  it("una risposta arrivata dopo un altro spostamento non sposta più niente", async () => {
    const { engine, key, go } = await shortRead(() => ({ selection: "D10", active: "D10" }));
    key("End");
    go(1, 1);
    await settle();
    expect(engine.selection().focus).toEqual({ row: 1, column: 1 });
    engine.destroy();
  });

  it("senza il comando del motore restano i bordi della griglia", async () => {
    const { engine, key } = await shortRead(undefined, ["selection.move", "edit.goToSpecial"]);
    key("End");
    expect(engine.selection().focus).toEqual({ row: 105, column: 25 });
    engine.destroy();
  });
});
