import { describe, expect, it } from "vitest";
import XLSX_GRID from "../src/__fixtures__/xlsx-grid.json";
import type { GridBytesSession, GridBytesWindow } from "../src/host/contract";
import type { Call } from "../src/host/fake";
import { CellWorkbook, type CellPorts } from "./fake-ipc-celle";

// La cartella delle schede vive scrive le celle (gesti-editor F-11, F-15):
// un valore confermato, o tolto con Canc, resta nella griglia, nella resa che
// si rilegge e nella cartella riaperta dopo il salvataggio.

const SESSION = XLSX_GRID.session as unknown as GridBytesSession;
const WINDOW = XLSX_GRID.windows.find((window) => window.sheet === SESSION.active) as unknown as GridBytesWindow;
const B2 = { sheet: "s1", row: "r1", column: "c1" };

function book() {
  const calls: Call[] = [];
  let opens = 0;
  const below: string[] = [];
  const ports: CellPorts = {
    openGridBytes: async () => ({ ...SESSION, instance: `i${++opens}` }),
    gridBytesWindow: async (_surface, _instance, request) => ({ ...structuredClone(WINDOW), revision: request.revision }),
    applyGridBytes: async (_surface, instance) => { below.push(instance); return XLSX_GRID.edit.commit as never; },
    closeGridBytes: async () => {},
  };
  return { cells: new CellWorkbook("Conti.xlsx", ports, (call) => calls.push(call)), calls, below };
}
const request = (revision: string) => ({ revision, sheet: "s1", row_start: 0, column_start: 0 });
const cell = (window: GridBytesWindow, key: typeof B2) =>
  window.cells.find((each) => each.key.row === key.row && each.key.column === key.column);

describe("la cartella delle schede vive", () => {
  it("senza scritture è la sessione e la finestra della fixture", async () => {
    const { cells } = book();
    const session = await cells.openGridBytes("xlsx", "Conti.xlsx", "", "base");
    expect(session.revision).toBe(SESSION.revision);
    const window = await cells.gridBytesWindow("xlsx", session.instance, request(session.revision));
    expect(cell(window, B2)?.display).toBe("800");
  });

  it("il valore confermato resta, e il giornale salvato lo porta nella cartella riaperta", async () => {
    const { cells, calls } = book();
    const session = await cells.openGridBytes("xlsx", "Conti.xlsx", "", "base");
    const commit = await cells.applyGridBytes("xlsx", session.instance, { revision: session.revision, patches: [{ cell: B2, before: "800", after: "1000" }] });
    expect(commit.revision).not.toBe(session.revision);
    expect(calls.map((call) => call.gate)).toEqual(["applyGridBytes"]);
    const window = await cells.gridBytesWindow("xlsx", session.instance, request(commit.revision));
    expect(cell(window, B2)).toMatchObject({ input: "1000", display: "1000", value: { kind: "number", value: 1000 } });

    // La resa si rilegge col giornale della nota, prima del salvataggio.
    const journal = commit.edit.inserted;
    const reread = await cells.openGridBytes("xlsx", "Conti.xlsx", journal, "base");
    expect(cell(await cells.gridBytesWindow("xlsx", reread.instance, request(reread.revision)), B2)?.display).toBe("1000");

    // Salvato, il giornale è nei byte: la cartella riaperta senza giornale lo mostra.
    cells.saved("Conti.xlsx", journal);
    const after = await cells.openGridBytes("xlsx", "Conti.xlsx", "", "base2");
    expect(cell(await cells.gridBytesWindow("xlsx", after.instance, request(after.revision)), B2)?.display).toBe("1000");
  });

  it("Canc svuota la cella; una revisione vecchia è un conflitto", async () => {
    const { cells } = book();
    const session = await cells.openGridBytes("xlsx", "Conti.xlsx", "", "base");
    const commit = await cells.applyGridBytes("xlsx", session.instance, { revision: session.revision, patches: [{ cell: B2, before: "800", after: "" }] });
    expect(cell(await cells.gridBytesWindow("xlsx", session.instance, request(commit.revision)), B2))
      .toMatchObject({ input: "", display: "", value: { kind: "blank" } });
    await expect(cells.applyGridBytes("xlsx", session.instance, { revision: session.revision, patches: [{ cell: B2, before: "", after: "1" }] }))
      .rejects.toMatchObject({ kind: "conflict" });
  });

  it("tornare al valore del file svuota il giornale", async () => {
    const { cells } = book();
    const session = await cells.openGridBytes("xlsx", "Conti.xlsx", "", "base");
    const first = await cells.applyGridBytes("xlsx", session.instance, { revision: session.revision, patches: [{ cell: B2, before: "800", after: "900" }] });
    const back = await cells.applyGridBytes("xlsx", session.instance, { revision: first.revision, patches: [{ cell: B2, before: "900", after: "800" }] });
    expect(back.edit).toMatchObject({ deleted: first.edit.inserted, inserted: "" });
  });

  it("un'altra cartella, o una sessione chiusa, va al finto di sotto", async () => {
    const { cells, below } = book();
    const other = await cells.openGridBytes("xlsx", "Altro.xlsx", "", "base");
    await cells.applyGridBytes("xlsx", other.instance, { revision: other.revision, patches: [] });
    const session = await cells.openGridBytes("xlsx", "Conti.xlsx", "", "base");
    await cells.closeGridBytes("xlsx", session.instance);
    await cells.applyGridBytes("xlsx", session.instance, { revision: session.revision, patches: [] });
    expect(below).toEqual([other.instance, session.instance]);
  });
});
