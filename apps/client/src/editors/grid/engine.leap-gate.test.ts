// @vitest-environment happy-dom
// Che cosa fa ogni metodo pubblico della griglia mentre un salto aspetta il
// motore e la cella attiva è ancora quella di prima. Un metodo nuovo che non è
// in questo elenco fa fallire la prova: chi lo aggiunge sceglie.
import { describe, expect, it, vi } from "vitest";
import { GridEngine } from "./engine";
import { held } from "./leap-test-support";

type Engine = Awaited<ReturnType<typeof held>>["engine"];

/// Agiscono sulla cella attiva o sulla selezione: aspettano il loro turno
/// (`_afterLeap`).
const GATED: Readonly<Record<string, (engine: Engine) => unknown>> = {
  undo: (engine) => engine.undo(),
  redo: (engine) => engine.redo(),
  command: (engine) => engine.command("home.bold"),
  run: (engine) => engine.run("home.bold"),
  openDialog: (engine) => engine.openDialog("formatCells"),
  writeFormula: (engine) => engine.writeFormula("SUM("),
  selectAll: (engine) => engine.selectAll(),
  copyCells: (engine) => engine.copyCells("copy").catch(() => {}),
  pasteCells: (engine) => engine.pasteCells(Promise.resolve("7")),
  startPaint: (engine) => engine.startPaint(),
  openActiveFilter: (engine) => engine.openActiveFilter(),
  filterColumn: (engine) => engine.filterColumn("B", { values: ["Roma"], blanks: false }),
  // Chiudere il foglio alle modifiche: dopo ciò che si è premuto prima.
  afterHeld: (engine) => engine.afterHeld(() => {}),
  zoomSelection: (engine) => engine.zoomSelection(),
};

/// Portano altrove, o chiudono: il salto si annulla con ciò che si è premuto.
const CANCELS: Readonly<Record<string, (engine: Engine) => unknown>> = {
  selectCell: (engine) => engine.selectCell("A2"),
  pointAt: (engine) => engine.pointAt(1, 1),
  setDoc: (engine) => engine.setDoc(""),
  destroy: (engine) => engine.destroy(),
};

/// Non toccano la cella attiva, o dicono soltanto ciò che si vede adesso.
const INDIFFERENT = [
  // Chi salva: aspettano o tengono il testo premuto, non lo scrivono altrove.
  "commitPending", "refusal", "inFlight", "writesLanded", "writesMark", "holding", "watchPending", "pendingText", "getDoc", "syncDoc",
  // Ciò che si vede adesso: chi agisce poi passa da un metodo qui sopra.
  "selection", "selectionRefs", "selectedText", "selectedObject", "cutRange", "rangeCount", "activeStyle", "activeComment",
  "activeCellBox", "activeSheetId", "editMode", "editingDraft", "sheetView", "lineSize", "viewportSize", "renderedCellCount",
  // Letture del provider sulla selezione di adesso: non cambiano niente.
  "query",
  // La cartella, il catalogo e lo stato.
  "commands", "offers", "servesCommands", "commandable", "writable", "readOnly", "tables", "book", "hiddenSheets", "sheetNames",
  "sheets", "setCommandEffects", "trayHost", "pdfLoader", "pdfExport", "cellEditorMounted",
  // L'aspetto, il fuoco e la sola lettura (la Visualizzazione passa da
  // `afterHeld`, quella della shell vale subito).
  "focus", "setTheme", "setPaper", "setViewing", "setReadOnly",
  // Il pennello acceso, il filtro per colonna e lo zoom del foglio.
  "painting", "stopPaint", "columnFilterClosed", "filtering", "filteredRows", "readColumnFilter",
  "zoomPercent", "previewZoom", "commitZoom", "zoomTo", "zoom100",
];

describe("ogni porta della griglia mentre un salto aspetta", () => {
  it("ogni metodo pubblico ha la sua scelta", () => {
    const names = Object.getOwnPropertyNames(GridEngine.prototype).filter((name) => name !== "constructor" && !name.startsWith("_"));
    expect(names.sort()).toEqual([...Object.keys(GATED), ...Object.keys(CANCELS), ...INDIFFERENT].sort());
  });

  it.each(Object.entries(GATED))("«%s» aspetta il suo turno", async (_name, act) => {
    const { engine, ctrl } = await held();
    ctrl("End");
    const before = engine.selection();
    expect(engine.holding()).toBe(false);
    act(engine);
    expect(engine.holding()).toBe(true);
    expect(engine.selection()).toEqual(before);
  });

  it.each(Object.entries(CANCELS))("«%s» annulla il salto", async (_name, act) => {
    const { engine, ctrl, type, cell } = await held();
    ctrl("End");
    type("12");
    expect(engine.holding()).toBe(true);
    const pointed = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: vi.fn(() => cell(1, 0)) });
    try {
      act(engine);
    } finally {
      if (pointed) Object.defineProperty(document, "elementFromPoint", pointed);
      else Reflect.deleteProperty(document, "elementFromPoint");
    }
    expect(engine.holding()).toBe(false);
  });
});
