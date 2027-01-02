// @vitest-environment happy-dom
// Le finestre delle celle parlano della cella attiva, e «Crea tabella» propone
// le intestazioni solo se sotto c'è almeno una riga.
import { expect, it, vi } from "vitest";
import { openLifetime } from "../../../ui/lifetime";
import { CELL_DIALOGS } from "./cells";
import type { DialogContext } from "./host";

/// Una selezione da B2 a D9, con la cella attiva in B2.
function context(range = "B2:D9") {
  const lineSize = vi.fn(() => 20);
  const engine = {
    selection: () => ({ anchor: { row: 1, column: 1 }, focus: { row: 8, column: 3 } }),
    selectionRefs: () => ({ sheet: "Foglio1", range, active: "$B$2" }),
    tables: () => [],
    lineSize,
  };
  const context = {
    engine,
    params: {},
    life: openLifetime(),
    fail: () => {},
    read: async (id: string) => (id === "cell.get" ? { type: "text" } : null),
    serves: () => true,
  } as unknown as DialogContext;
  return { context, lineSize };
}

it.each([["rowHeight", "row"], ["columnWidth", "column"]])("%s propone la misura della cella attiva", async (id, axis) => {
  const { context: given, lineSize } = context();
  expect(await CELL_DIALOGS[id]!(given)).not.toBeNull();
  expect(lineSize).toHaveBeenCalledWith(axis, 1);
});

it.each([["B2:D9", true], ["$B$2:$D$9", true], ["B2", false], ["B2:D2", false]])("su %s l'intestazione è proposta: %s", async (range, header) => {
  const { context: given } = context(range);
  const spec = await CELL_DIALOGS.createTable!(given);
  expect(spec!.body.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(header);
});
