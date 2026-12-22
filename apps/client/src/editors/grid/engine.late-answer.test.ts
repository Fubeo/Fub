// @vitest-environment happy-dom
// La risposta di un comando arrivata dopo che la persona si è spostata: ciò
// che il comando ha fatto entra, la selezione resta dove l'ha messa lei. Un
// Ctrl+Fine o un Ctrl+freccia che aspetta il motore è già uno spostamento.
import { afterEach, describe, expect, it } from "vitest";
import type { GridCommand, GridCommandOutcome } from "../../host/contract";
import type { GridHost } from "./engine";
import { settle, workbookHost, workbookMounted } from "./test-support";

afterEach(() => {
  document.body.replaceChildren();
});

const FILL = JSON.stringify({ source: "A1:A2", target: "A1:A5" });
const at = (row: number, column: number) => ({ anchor: { row, column }, focus: { row, column } });

type Answers = {
  readonly landing?: (command: GridCommand) => { selection: string; active: string };
  readonly result?: (command: GridCommand) => string | null;
  /// Cambia la risposta di un comando prima che arrivi alla griglia.
  readonly outcome?: (command: GridCommand, outcome: GridCommandOutcome) => GridCommandOutcome;
  /// Le righe che la griglia legge; di serie tutte.
  readonly rows?: number;
};

/// La cartella col motore che non risponde finché non si chiama `release`; un
/// riempimento entrato scrive «riempito» in A5.
async function held(answers: Answers = {}) {
  let filled = false;
  const grid = workbookHost({
    landing: answers.landing ?? (() => ({ selection: "C10", active: "C10" })),
    result: answers.result,
    window: (window) => {
      if (answers.rows !== undefined) {
        window.rows = window.rows.slice(0, answers.rows);
        window.cells = window.cells.filter((cell) => window.rows.some((row) => row.id === cell.key.row));
      }
      const row = window.rows[4];
      const model = window.cells[0];
      if (filled && row && model) {
        const key = { ...model.key, row: row.id, column: window.columns[0]!.id };
        window.cells = [...window.cells.filter((cell) => cell.key.row !== key.row || cell.key.column !== key.column), { ...model, key, display: "riempito" }];
      }
    },
  });
  const host: GridHost = {
    ...grid.host,
    gridBytesCommand: async (surface, instance, request) => {
      const outcome = await grid.host.gridBytesCommand(surface, instance, request);
      if (request.command.id === "edit.autoFill") filled = true;
      return answers.outcome?.(request.command, outcome) ?? outcome;
    },
  };
  const mounted = await workbookMounted({ ...grid, host }, "", grid.base);
  const key = (name: string, init: KeyboardEventInit = {}) =>
    mounted.viewport.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
  const ctrl = (name: string) => key(name, { ctrlKey: true });
  grid.hold(true);
  const release = async () => {
    grid.hold(false);
    grid.release();
    for (let turn = 0; turn < 4; turn += 1) await settle();
  };
  return { ...mounted, grid, key, ctrl, release };
}

describe("un comando risponde dopo che ci si è spostati", () => {
  it("senza spostamenti il riempimento lascia scelto ciò che ha riempito", async () => {
    const { engine, release, cell } = await held();
    engine.command("edit.autoFill", FILL);
    await settle();
    await release();
    expect(engine.selectionRefs()).toMatchObject({ range: "A1:A5", active: "A1" });
    expect(cell(4, 0)?.textContent).toBe("riempito");
    engine.destroy();
  });

  it("Ctrl+Fine dato mentre il riempimento aspetta arriva all'ultima cella", async () => {
    const { engine, ctrl, release } = await held();
    engine.command("edit.autoFill", FILL);
    await settle();
    ctrl("End");
    await release();
    expect(engine.selection()).toEqual(at(9, 2));
    engine.destroy();
  });

  it("una freccia resta dov'è andata, coi valori riempiti e senza formiche", async () => {
    const { engine, host, key, release, cell } = await held();
    engine.command("edit.autoFill", FILL);
    await settle();
    key("ArrowRight");
    key("ArrowDown");
    await release();
    expect(engine.selection()).toEqual(at(1, 1));
    expect(cell(4, 0)?.textContent).toBe("riempito");
    expect([...host.querySelectorAll<HTMLElement>(".grid-mark-ants")].filter((mark) => !mark.hidden)).toEqual([]);
    engine.destroy();
  });

  it("un clic e la riga Trova valgono come una freccia, anche con annulla in volo", async () => {
    const { engine, go, release, grid } = await held();
    grid.hold(false);
    engine.command("home.bold");
    await settle();
    grid.hold(true);
    engine.undo();
    await settle();
    go(2, 1);
    await release();
    expect(engine.selection()).toEqual(at(2, 1));
    grid.hold(true);
    engine.command("home.bold");
    await settle();
    engine.selectCell("B1");
    await release();
    expect(engine.selection()).toEqual(at(0, 1));
    engine.destroy();
  });

  it("due comandi di fila senza spostamenti: vale la selezione dell'ultimo", async () => {
    const { engine, release } = await held();
    engine.command("home.bold");
    engine.command("edit.autoFill", FILL);
    await settle();
    await release();
    expect(engine.selectionRefs().range).toBe("A1:A5");
    engine.destroy();
  });

  it("un comando dato dopo lo spostamento mette la sua selezione", async () => {
    const { engine, ctrl, release } = await held();
    ctrl("End");
    engine.command("selection.set", JSON.stringify({ range: "B2:B4" }));
    await settle();
    await release();
    expect(engine.selectionRefs()).toMatchObject({ range: "B2:B4", active: "B2" });
    engine.destroy();
  });

  it("la cella che il comando chiede di aprire non è quella dove ci si è spostati", async () => {
    const { engine, host, key, release } = await held({
      result: (command) => command.id === "formulas.autoSum" ? JSON.stringify({ editCell: { text: "=SUM()" } }) : null,
    });
    engine.command("formulas.autoSum");
    await settle();
    key("ArrowDown");
    await release();
    expect(engine.selection()).toEqual(at(1, 0));
    expect(host.querySelector<HTMLElement>(".grid-cell-editor")?.textContent ?? "").not.toContain("SUM");
    engine.destroy();
  });

  it("un comando che porta su un altro foglio ci porta anche dopo uno spostamento", async () => {
    const { engine, key, release } = await held({
      outcome: (command, outcome) => command.id === "home.bold"
        ? { ...outcome, selection: { sheet: outcome.sheets[1]!.id, selection: "B2", active: "B2" } }
        : outcome,
    });
    engine.command("home.bold");
    await settle();
    key("ArrowDown");
    await release();
    expect(engine.selectionRefs()).toEqual({ sheet: "Note", range: "B2", active: "B2" });
    engine.destroy();
  });
});

describe("i salti che aspettano il motore", () => {
  const steps = (command: GridCommand) => command.active === "A1" ? { selection: "A40", active: "A40" } : { selection: "A90", active: "A90" };

  it("due Ctrl+Giù svelti fanno due salti, il secondo da dove arriva il primo", async () => {
    const { engine, ctrl, release, grid } = await held({ rows: 4, landing: steps });
    ctrl("ArrowDown");
    ctrl("ArrowDown");
    await release();
    expect(grid.given.map((request) => request.command.active)).toEqual(["A1", "A40"]);
    expect(engine.selection()).toEqual(at(89, 0));
    engine.destroy();
  });

  it("una freccia dopo i salti in attesa parte da dove arrivano; un clic li cancella", async () => {
    const { engine, ctrl, key, go, grid, release } = await held({ rows: 4, landing: steps });
    ctrl("ArrowDown");
    ctrl("ArrowDown");
    key("ArrowRight");
    await release();
    expect(engine.selection()).toEqual(at(89, 1));
    engine.selectCell("A1");
    grid.hold(true);
    ctrl("ArrowDown");
    ctrl("ArrowDown");
    go(0, 1);
    await release();
    expect(engine.selection()).toEqual(at(0, 1));
    ctrl("End");
    await release();
    expect(engine.selection()).toEqual(at(89, 0));
    engine.destroy();
  });

  it("un rifiuto o una risposta vuota porta al bordo che la griglia conosce, e il salto dopo funziona", async () => {
    const { engine, ctrl, release, grid } = await held({ rows: 4, landing: steps });
    grid.failCommand({ kind: "bad_args", message: "no" });
    ctrl("End");
    await release();
    expect(engine.selection()).toEqual(at(105, 25));
    grid.failCommand(null);
    ctrl("End");
    await release();
    expect(engine.selection()).toEqual(at(89, 0));
    engine.destroy();
  });

  it("la cartella riaperta sotto il salto: lo chiede alla sessione nuova", async () => {
    const { engine, ctrl, release, grid } = await held();
    ctrl("End");
    grid.save(grid.journal());
    engine.syncDoc(grid.journal());
    await release();
    expect(grid.opened).toHaveLength(2);
    expect(engine.selection()).toEqual(at(9, 2));
    engine.destroy();
  });
});
