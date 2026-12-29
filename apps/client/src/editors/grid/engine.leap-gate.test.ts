// @vitest-environment happy-dom
// Che cosa fa ogni metodo pubblico della griglia mentre un salto aspetta il
// motore, o una formula confermata si prova, e la cella attiva è ancora quella
// di prima. Un metodo nuovo che non è in questo elenco fa fallire la prova: chi
// lo aggiunge sceglie.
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
  openCell: (engine) => engine.openCell("Conti", "C3", JSON.stringify({ range: "C3", active: "C3" })),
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
  "commitPending", "refusal", "inFlight", "writesLanded", "writesMark", "holding", "watchPending", "hasPending", "pendingText", "getDoc", "syncDoc",
  // Chi porta via il foglio: leggono il testo rimasto fuori e ascoltano i
  // rifiuti. Ciò che un salto tiene lo dà `commitPending`, che lo aspetta.
  "openText", "watchRefused",
  // Ciò che si vede adesso: chi agisce poi passa da un metodo qui sopra.
  "selection", "selectionRefs", "selectedText", "selectedObject", "cutRange", "rangeCount", "activeStyle", "activeComment",
  "activeCellBox", "activeSheetId", "editMode", "editingDraft", "sheetView", "lineSize", "viewportSize", "renderedCellCount", "cellRead",
  // Se la mano sta ancora trascinando: lo chiede il pannello prima di seguire.
  "dragging",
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

  /// Portano altrove: un salto lo annullano, una formula confermata la
  /// aspettano.
  const waits = Object.entries({ ...GATED, selectCell: CANCELS.selectCell! });

  it.each(waits)("«%s» aspetta la formula in prova, e non perde ciò che si è premuto", async (_name, act) => {
    let answer = (): void => {};
    const { engine, grid, cells, go, type, key, formula, turns } = await held({ evaluate: () => new Promise((resolve) => { answer = resolve; }) });
    grid.hold(false);
    go(3, 1);
    formula();
    type("5");
    key("Enter");
    act(engine);
    expect(engine.editingDraft()).toBe("=1+1");
    expect(engine.selection()).toEqual({ anchor: { row: 3, column: 1 }, focus: { row: 3, column: 1 } });
    await turns();
    expect(cells()).toEqual([]);
    answer();
    await turns();
    expect(cells().slice(0, 2)).toEqual(["s1!B4==1+1", "s1!B5=5"]);
  });

  it("«pointAt» risponde subito, e mentre la formula si prova non sceglie: il menu si apre al suo turno", async () => {
    const { engine, grid, cell, go, type, formula } = await held({ evaluate: () => new Promise(() => {}) });
    grid.hold(false);
    go(3, 1);
    formula();
    type("5");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => cell(1, 0) });
    try {
      expect(engine.pointAt(1, 1)).toBeNull();
    } finally {
      Reflect.deleteProperty(document, "elementFromPoint");
    }
    expect(engine.holding()).toBe(true);
    expect(engine.editingDraft()).toBe("=1+1");
    expect(engine.selection()).toEqual({ anchor: { row: 3, column: 1 }, focus: { row: 3, column: 1 } });
  });
});
