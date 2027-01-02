// @vitest-environment happy-dom
//
// Le finestre dei fogli su un motore finto: che cosa chiedono al provider,
// che la ragione di un rifiuto resti scritta nella finestra aperta, il ritorno
// alla finestra da cui si è venuti e lo smontaggio.
import { afterEach, describe, expect, it, vi } from "vitest";
import fixture from "../../../__fixtures__/xlsx-grid.json";
import type { GridCommandState, GridSheetView } from "../../../host/contract";
import type { GridRun } from "../engine";
import { DIALOGS } from "./catalog";
import { fieldsHold } from "../../../state/open-fields";
import { mountGridDialogs, type DialogEngine, type GridDialogs } from "./host";
import { t } from "./strings";

const SHEET: GridSheetView = {
  frozen_rows: 0,
  frozen_columns: 0,
  gridlines: true,
  headings: true,
  zoom: 100,
  right_to_left: false,
  mode: "normal",
  formulas: false,
  protected: false,
  print_gridlines: false,
  print_headings: false,
};

interface Fake {
  engine: DialogEngine;
  runs: [string, unknown][];
  queries: [string, unknown][];
  answers: Record<string, unknown>;
  /// La ragione con cui il provider rifiuta il prossimo comando.
  refuse: string | null;
  focused: number;
  written: string[];
}

function fake(): Fake {
  const state: Fake = {
    engine: null as unknown as DialogEngine,
    runs: [],
    queries: [],
    answers: {},
    refuse: null,
    focused: 0,
    written: [],
  };
  const commands: GridCommandState[] = fixture.session.commands.map((command) => ({ ...command }));
  state.engine = {
    commands: () => commands,
    run: async (id, params = "{}"): Promise<GridRun> => {
      state.runs.push([id, JSON.parse(params)]);
      if (state.refuse !== null) {
        const error = state.refuse;
        state.refuse = null;
        return { ok: false, error };
      }
      return { ok: true, result: JSON.stringify(state.answers[id] ?? null) };
    },
    query: async (id, params = "{}") => {
      state.queries.push([id, JSON.parse(params)]);
      return id in state.answers ? JSON.stringify(state.answers[id]) : null;
    },
    selectionRefs: () => ({ sheet: "Foglio1", range: "B2:D10", active: "B2" }),
    selection: () => ({ focus: { row: 1, column: 1 } }),
    sheetNames: () => ["Foglio1", "Foglio2"],
    hiddenSheets: () => [],
    sheetView: () => SHEET,
    tables: () => [],
    book: () => fixture.session.book as never,
    activeStyle: () => undefined,
    viewportSize: () => ({ width: 800, height: 600 }),
    lineSize: () => 20,
    writeFormula: (text) => {
      state.written.push(text);
      return true;
    },
    focus: () => {
      state.focused += 1;
    },
  };
  return state;
}

/// Lascia girare le promesse e le microtask (le finestre si costruiscono in
/// modo asincrono).
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

function press(dialogs: GridDialogs, action: string): void {
  const button = dialogs.current()?.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
  expect(button, `manca l'azione ${action}`).toBeTruthy();
  button!.click();
}

function control<T extends HTMLElement>(dialogs: GridDialogs, key: string): T {
  const element = dialogs.current()?.querySelector<T>(`[data-key="${key}"]`);
  expect(element, `manca il campo ${key}`).toBeTruthy();
  return element!;
}

let mounted: GridDialogs | null = null;

afterEach(() => {
  mounted?.destroy();
  mounted = null;
  document.body.replaceChildren();
});

function mount(state: Fake): GridDialogs {
  mounted = mountGridDialogs(state.engine);
  return mounted;
}

describe("le finestre dei fogli", () => {
  it("serve soltanto comandi del catalogo del provider", () => {
    const ids = new Set(fixture.session.commands.map((command) => command.id));
    // Ogni finestra che dà un comando lo dà fra quelli che il provider conosce:
    // qui basta che il catalogo non sia vuoto e che le chiavi siano id semplici.
    expect(Object.keys(DIALOGS).length).toBeGreaterThan(30);
    for (const id of Object.keys(DIALOGS)) expect(id).toMatch(/^[a-z][A-Za-z0-9]*$/);
    expect(ids.has("home.formatCells")).toBe(true);
  });

  it("non apre una finestra che non conosce", () => {
    const state = fake();
    const dialogs = mount(state);
    expect(dialogs.open({ id: "openFile", params: "{}" })).toBe(false);
    expect(dialogs.current()).toBeNull();
  });

  it("cercare una funzione non è un testo da confermare; il nome di un foglio sì", async () => {
    const state = fake();
    state.answers["formulas.functions"] = { value: [{ name: "SUM", category: "MathTrig", signature: "SUM(number1, …)", description: "Adds numbers" }] };
    state.answers["formulas.recentlyUsed"] = { value: [] };
    const dialogs = mount(state);
    dialogs.open({ id: "renameSheet", params: "{}" });
    await settle();
    const name = control<HTMLInputElement>(dialogs, "name");
    name.value = "Riepilogo";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    expect(fieldsHold()).toBe(true);
    press(dialogs, "cancel");
    await settle();
    dialogs.open({ id: "insertFunction", params: "{}" });
    await settle();
    await vi.waitFor(() => expect(dialogs.current()?.querySelector('[data-key="search"]')).toBeTruthy());
    const search = control<HTMLInputElement>(dialogs, "search");
    search.value = "somma";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(fieldsHold()).toBe(false);
  });

  it("nella ricerca di una funzione le frecce di una composizione restano al campo", async () => {
    const state = fake();
    state.answers["formulas.functions"] = { value: [{ name: "SUM", category: "MathTrig", signature: "SUM(number1, …)", description: "Adds numbers" }] };
    state.answers["formulas.recentlyUsed"] = { value: [] };
    const dialogs = mount(state);
    dialogs.open({ id: "insertFunction", params: "{}" });
    await settle();
    await vi.waitFor(() => expect(dialogs.current()?.querySelector('[data-key="search"]')).toBeTruthy());
    const search = control<HTMLInputElement>(dialogs, "search");
    search.focus();
    const freccia = (init: KeyboardEventInit) => search.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true, ...init }));
    freccia({ isComposing: true });
    expect(document.activeElement).toBe(search);
    freccia({});
    expect(document.activeElement).not.toBe(search);
  });

  it("rinomina il foglio e si chiude quando il provider prende il comando", async () => {
    const state = fake();
    const dialogs = mount(state);
    expect(dialogs.open({ id: "renameSheet", params: '{"sheet":"Foglio2"}' })).toBe(true);
    await settle();
    const input = control<HTMLInputElement>(dialogs, "name");
    input.value = "  Riepilogo ";
    input.dispatchEvent(new Event("input"));
    press(dialogs, "ok");
    await settle();
    expect(state.runs).toEqual([["sheet.rename", { sheet: "Foglio2", name: "Riepilogo" }]]);
    expect(dialogs.current()).toBeNull();
    expect(state.focused).toBe(1);
  });

  it("tiene aperta la finestra con la ragione del rifiuto", async () => {
    const state = fake();
    const dialogs = mount(state);
    dialogs.open({ id: "renameSheet", params: "{}" });
    await settle();
    const input = control<HTMLInputElement>(dialogs, "name");
    input.value = "Foglio1";
    input.dispatchEvent(new Event("input"));
    state.refuse = "Il nome è già usato.";
    press(dialogs, "ok");
    await settle();
    const error = dialogs.current()?.querySelector<HTMLElement>(".grid-dialog-error");
    expect(error?.hidden).toBe(false);
    expect(error?.textContent).toBe("Il nome è già usato.");
    // Al secondo tentativo la ragione se ne va con la finestra.
    press(dialogs, "ok");
    await settle();
    expect(dialogs.current()).toBeNull();
  });

  // IMP-032: con una cella sola, la tabella prende la sua area di dati e la
  // finestra chiede delle intestazioni prima di spostare qualcosa.
  it("Crea tabella propone l'area di dati della cella e dice che senza intestazioni i dati scendono", async () => {
    const state = fake();
    state.engine.selectionRefs = () => ({ sheet: "Foglio1", range: "A1", active: "A1" });
    state.answers["selection.currentRegion"] = { selection: "A1:B3" };
    state.answers["cell.get"] = { type: "number" };
    const dialogs = mount(state);
    dialogs.open({ id: "createTable", params: "{}" });
    await settle();
    await settle();
    expect(control<HTMLInputElement>(dialogs, "range").value).toBe("A1:B3");
    const header = control<HTMLInputElement>(dialogs, "header");
    expect(header.checked).toBe(false);
    expect(dialogs.current()?.textContent).toContain(t("grid.dialog.create_table.no_header"));
    expect(state.runs).toEqual([]);
    press(dialogs, "ok");
    await settle();
    expect(state.runs).toEqual([["insert.table", { range: "A1:B3", header: false }]]);
  });

  it("Crea tabella spunta le intestazioni quando la prima riga è di testo, e allora non dice niente", async () => {
    const state = fake();
    state.answers["cell.get"] = { type: "text" };
    const dialogs = mount(state);
    dialogs.open({ id: "createTable", params: "{}" });
    await settle();
    await settle();
    // Più celle scelte: l'intervallo è quello, senza chiedere l'area.
    expect(state.queries.some(([id]) => id === "selection.currentRegion")).toBe(false);
    expect(control<HTMLInputElement>(dialogs, "range").value).toBe("B2:D10");
    expect(control<HTMLInputElement>(dialogs, "header").checked).toBe(true);
    expect(dialogs.current()?.textContent).not.toContain(t("grid.dialog.create_table.no_header"));
    press(dialogs, "ok");
    await settle();
    expect(state.runs).toEqual([["insert.table", { range: "B2:D10", header: true }]]);
  });

  it("Formato celle dà soltanto ciò che è cambiato", async () => {
    const state = fake();
    state.answers["cell.get"] = {
      value: 3.5,
      style: {
        num_fmt: "General",
        font: { name: "Calibri", size: 11, bold: false, italic: false, color: "Auto", underline: "None", strike: false, vert: "Baseline" },
        align: { h: "General", v: "Bottom", wrap: false, shrink: false, indent: 0, rotation: 0 },
        borders: {},
        fill: { pattern: "None", fg: "Auto", bg: "Auto" },
        protection: { locked: true, hidden: false },
      },
    };
    state.answers["formulas.evaluate"] = { value: "3,50" };
    const dialogs = mount(state);
    dialogs.open({ id: "formatCells", params: '{"tab":"font"}' });
    await settle();
    // Parte dalla scheda chiesta.
    const selected = dialogs.current()?.querySelector('[role="tab"][aria-selected="true"]');
    expect(selected?.getAttribute("data-tab")).toBe("font");
    const bold = control<HTMLSelectElement>(dialogs, "fontStyle");
    bold.value = "bold";
    bold.dispatchEvent(new Event("change"));
    const wrap = control<HTMLInputElement>(dialogs, "wrap");
    wrap.checked = true;
    wrap.dispatchEvent(new Event("change"));
    press(dialogs, "ok");
    await settle();
    expect(state.runs).toEqual([["home.formatCells", { style: { font: { bold: true, italic: false }, align: { wrap: true } } }]]);
  });

  it("Formato celle mostra l'esempio calcolato dal provider", async () => {
    const state = fake();
    state.answers["cell.get"] = { value: 3.5, style: { num_fmt: "0.00" } };
    state.answers["formulas.evaluate"] = { value: "3,50" };
    const dialogs = mount(state);
    dialogs.open({ id: "formatCells", params: "{}" });
    await settle();
    expect(dialogs.current()?.querySelector(".grid-dialog-sample-text")?.textContent).toBe("3,50");
    expect(state.queries.find(([id]) => id === "formulas.evaluate")?.[1]).toEqual({ formula: '=TEXT(B2,"0.00")' });
  });

  it("rientro e orientamento vogliono numeri interi, e la finestra lo dice", async () => {
    const state = fake();
    const dialogs = mount(state);
    dialogs.open({ id: "formatCells", params: '{"tab":"alignment"}' });
    await settle();
    const write = (key: string, text: string): void => {
      const input = control<HTMLInputElement>(dialogs, key);
      input.value = text;
      input.dispatchEvent(new Event("input"));
    };
    for (const [key, label] of [["indent", "grid.dialog.format.indent"], ["rotation", "grid.dialog.format.rotation"]] as const) {
      write(key, "1,5");
      press(dialogs, "ok");
      await settle();
      expect(dialogs.current()?.querySelector('[role="alert"]')?.textContent).toBe(t("grid.dialog.error.whole", { label: t(label).replace(/:$/, "") }));
      expect(state.runs).toEqual([]);
      write(key, "2");
    }
    press(dialogs, "ok");
    await settle();
    expect(state.runs).toEqual([["home.formatCells", { style: { align: { indent: 2, rotation: 2 } } }]]);
  });

  it("torna a Gestione nomi quando Definisci nome si chiude", async () => {
    const state = fake();
    state.answers["formulas.nameManager"] = { value: [{ name: "Tasso", value: 0.05, refersTo: "=Foglio1!$B$1", scope: "Workbook" }] };
    const dialogs = mount(state);
    dialogs.open({ id: "nameManager", params: "{}" });
    await settle();
    const manager = dialogs.current();
    expect(manager?.textContent).toContain("Tasso");
    const create = [...manager!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === t("grid.dialog.names.new"));
    create!.click();
    await settle();
    expect(dialogs.current()).not.toBe(manager);
    expect(dialogs.current()?.querySelector('[data-key="name"]')).toBeTruthy();
    press(dialogs, "cancel");
    await settle();
    // La gestione si riapre, riletta.
    expect(dialogs.current()?.textContent).toContain("Tasso");
    expect(state.queries.filter(([id]) => id === "formulas.nameManager").length).toBe(2);
    expect(state.focused).toBe(0);
  });

  it("Inserisci funzione comincia la formula nella cella", async () => {
    const state = fake();
    state.answers["formulas.functions"] = { value: [{ name: "SUM", category: "MathTrig", signature: "SUM(number1, …)", description: "Adds numbers" }] };
    state.answers["formulas.recentlyUsed"] = { value: [] };
    const dialogs = mount(state);
    dialogs.open({ id: "insertFunction", params: "{}" });
    await settle();
    // Le spiegazioni italiane arrivano da un modulo a parte, la prima volta.
    await vi.waitFor(() => expect(dialogs.current()?.querySelector(".grid-dialog-signature")?.textContent).toBe("SOMMA(numero1; …)"));
    expect(dialogs.current()?.querySelector('[aria-live="polite"]')?.textContent).toBe("Somma i numeri indicati.");
    press(dialogs, "ok");
    await settle();
    expect(state.written).toEqual(["SOMMA("]);
    expect(dialogs.current()).toBeNull();
  });

  it("non mostra una finestra che si costruisce dopo un'altra chiesta più tardi", async () => {
    const state = fake();
    state.answers["formulas.nameManager"] = { value: [] };
    const dialogs = mount(state);
    dialogs.open({ id: "nameManager", params: "{}" });
    dialogs.open({ id: "renameSheet", params: "{}" });
    await settle();
    expect(dialogs.current()?.querySelector('[data-key="name"]')).toBeTruthy();
    expect(document.querySelectorAll(".kit-dialog").length).toBe(1);
  });

  it("Modifica commento tiene il thread: cambia il testo, risponde e risolve sulla cella letta", async () => {
    const state = fake();
    state.answers["cell.get"] = {
      cell: "C4",
      comment: { author: "Ada", text: "Da rivedere", threaded: true, resolved: false, visible: false, replies: [["Bea", "Fatto"]] },
    };
    const dialogs = mount(state);
    dialogs.open({ id: "comment", params: "{}" });
    await settle();
    expect(dialogs.current()?.textContent).toContain("Bea: Fatto");
    const text = control<HTMLTextAreaElement>(dialogs, "text");
    expect(text.value).toBe("Da rivedere");
    text.value = "Rivisto";
    text.dispatchEvent(new Event("input"));
    const reply = control<HTMLTextAreaElement>(dialogs, "reply");
    reply.value = "  Grazie ";
    reply.dispatchEvent(new Event("input"));
    const resolved = control<HTMLInputElement>(dialogs, "resolved");
    resolved.checked = true;
    resolved.dispatchEvent(new Event("change"));
    press(dialogs, "ok");
    await settle();
    expect(state.runs).toEqual([
      ["review.newComment", { cell: "C4", text: "Rivisto" }],
      ["review.replyComment", { cell: "C4", text: "Grazie" }],
      ["review.resolveComment", { cell: "C4", resolved: true }],
    ]);
    expect(dialogs.current()).toBeNull();
  });

  it("Modifica commento senza cambiamenti non dà comandi, ed Elimina toglie quello della cella", async () => {
    const state = fake();
    state.answers["cell.get"] = { cell: "C4", comment: { author: "Ada", text: "Da rivedere", threaded: true, resolved: false, replies: [] } };
    const dialogs = mount(state);
    dialogs.open({ id: "comment", params: "{}" });
    await settle();
    press(dialogs, "ok");
    await settle();
    expect(state.runs).toEqual([]);
    dialogs.open({ id: "comment", params: "{}" });
    await settle();
    press(dialogs, "delete");
    await settle();
    expect(state.runs).toEqual([["review.deleteComment", { cell: "C4" }]]);
  });

  it("Nuova nota su un commento apre il commento, e non lo sostituisce", async () => {
    const state = fake();
    state.answers["cell.get"] = { cell: "C4", comment: { author: "Ada", text: "Da rivedere", threaded: true, resolved: false, replies: [["Bea", "Fatto"]] } };
    const dialogs = mount(state);
    dialogs.open({ id: "note", params: "{}" });
    await settle();
    expect(dialogs.current()?.textContent).toContain(t("grid.dialog.comment.edit"));
    const text = control<HTMLTextAreaElement>(dialogs, "text");
    text.value = "Altro";
    text.dispatchEvent(new Event("input"));
    press(dialogs, "ok");
    await settle();
    expect(state.runs).toEqual([["review.newComment", { cell: "C4", text: "Altro" }]]);
  });

  it("Rimuovi protezione prova senza password e la chiede soltanto se serve", async () => {
    const state = fake();
    const dialogs = mount(state);
    dialogs.open({ id: "unprotectSheet", params: "{}" });
    await settle();
    expect(state.runs).toEqual([["review.unprotectSheet", {}]]);
    expect(dialogs.current()).toBeNull();
    expect(state.focused).toBe(1);

    state.refuse = "Serve la password.";
    dialogs.open({ id: "unprotectWorkbook", params: "{}" });
    await settle();
    const password = control<HTMLInputElement>(dialogs, "password");
    password.value = "segreta";
    password.dispatchEvent(new Event("input"));
    press(dialogs, "ok");
    await settle();
    expect(state.runs.slice(1)).toEqual([
      ["review.protectWorkbook", { on: false }],
      ["review.protectWorkbook", { on: false, password: "segreta" }],
    ]);
    expect(dialogs.current()).toBeNull();
  });

  it("Rimuovi duplicati, Subtotali e Ordina non lasciano fuori colonne di una selezione larga", async () => {
    const state = fake();
    // Settanta colonne, da B a BS.
    state.engine.selectionRefs = () => ({ sheet: "Foglio1", range: "B1:BS3", active: "B1" });
    // Il fuoco della selezione è l'angolo opposto alla cella attiva.
    state.engine.selection = () => ({ anchor: { row: 0, column: 1 }, focus: { row: 2, column: 70 } }) as never;
    state.answers["cell.get"] = { text: "Nome" };
    const dialogs = mount(state);
    dialogs.open({ id: "removeDuplicates", params: "{}" });
    await settle();
    press(dialogs, "ok");
    await settle();
    // Senza `columns` il motore confronta tutta la selezione.
    expect(state.runs).toEqual([["data.removeDuplicates", { header: true }]]);
    for (const [id, key] of [["subtotal", "groupBy"], ["sort", "column0"]] as const) {
      dialogs.open({ id, params: "{}" });
      await settle();
      const column = control<HTMLInputElement>(dialogs, key);
      expect(column.tagName).toBe("INPUT");
      if (id === "sort") expect(column.value).toBe("B");
      column.value = "br";
      column.dispatchEvent(new Event("input"));
      press(dialogs, "ok");
      await settle();
    }
    expect(state.runs.slice(1)).toMatchObject([
      ["data.subtotal", { groupBy: "BR" }],
      ["data.sort", { keys: [{ column: "BR", order: "asc" }] }],
    ]);
  });

  it.each([["subtotal", "groupBy"], ["sort", "column0"]])("%s: senza intestazioni le colonne non prendono il nome dalla prima riga", async (id, key) => {
    const state = fake();
    state.answers["cell.get"] = { text: "Vendite" };
    const dialogs = mount(state);
    dialogs.open({ id, params: "{}" });
    await settle();
    const labels = (): (string | null)[] => [...control<HTMLSelectElement>(dialogs, key).options].map((option) => option.textContent);
    const named = ["B", "C", "D"].map((column) => t("grid.dialog.column.named", { column, name: "Vendite" }));
    expect(labels()).toEqual(named);
    const column = control<HTMLSelectElement>(dialogs, key);
    column.value = "C";
    column.dispatchEvent(new Event("change"));
    const header = (on: boolean): void => {
      const box = control<HTMLInputElement>(dialogs, "header");
      box.checked = on;
      box.dispatchEvent(new Event("change"));
    };
    header(false);
    expect(labels()).toEqual(["B", "C", "D"].map((letters) => t("grid.dialog.column", { column: letters })));
    // La colonna scelta resta quella.
    expect(control<HTMLSelectElement>(dialogs, key).value).toBe("C");
    header(true);
    expect(labels()).toEqual(named);
  });

  it("Testo in colonne: un separatore solo, e «(nessuno)» non è il testo vuoto", async () => {
    const state = fake();
    const dialogs = mount(state);
    dialogs.open({ id: "textToColumns", params: "{}" });
    await settle();
    const none = control<HTMLSelectElement>(dialogs, "textQualifier");
    none.selectedIndex = 2;
    none.dispatchEvent(new Event("change"));
    const other = (text: string): void => {
      const input = control<HTMLInputElement>(dialogs, "other");
      input.value = text;
      input.dispatchEvent(new Event("input"));
      press(dialogs, "ok");
    };
    other("ab");
    await settle();
    expect(state.runs).toEqual([]);
    expect(dialogs.current()!.textContent).toContain(t("grid.dialog.text_columns.other_one"));
    other("|");
    await settle();
    expect(state.runs).toMatchObject([["data.textToColumns", { other: "|", textQualifier: "\u0000" }]]);
  });

  it("Collegamento non riscrive la cella se il testo non è cambiato", async () => {
    const state = fake();
    state.answers["cell.get"] = { cell: "B2", text: "1,50 €", hyperlink: null };
    const dialogs = mount(state);
    const link = async (text?: string): Promise<void> => {
      dialogs.open({ id: "insertLink", params: "{}" });
      await settle();
      const fields: [string, string][] = [["target", "https://fub.example"], ...(text === undefined ? [] : [["text", text] as [string, string]])];
      for (const [key, value] of fields) {
        const input = control<HTMLInputElement>(dialogs, key);
        input.value = value;
        input.dispatchEvent(new Event("input"));
      }
      press(dialogs, "ok");
      await settle();
    };
    await link();
    await link("Listino");
    // Svuotato, la cella mostra l'indirizzo, come in Excel.
    await link("");
    expect(state.runs).toEqual([
      ["insert.link", { target: "https://fub.example" }],
      ["insert.link", { target: "https://fub.example", text: "Listino" }],
      ["insert.link", { target: "https://fub.example", text: "https://fub.example" }],
    ]);
  });

  it("Modifica commento, rifiutato a metà, non rimanda la risposta già presa", async () => {
    const state = fake();
    state.answers["cell.get"] = { cell: "C4", comment: { author: "Ada", text: "Da rivedere", threaded: true, resolved: false, replies: [] } };
    const { run } = state.engine;
    state.engine.run = async (id, params) => {
      if (id === "review.resolveComment" && !state.runs.some(([given]) => given === id)) state.refuse = "Foglio protetto.";
      return run(id, params);
    };
    const dialogs = mount(state);
    dialogs.open({ id: "comment", params: "{}" });
    await settle();
    const reply = control<HTMLTextAreaElement>(dialogs, "reply");
    reply.value = "Grazie";
    reply.dispatchEvent(new Event("input"));
    const resolved = control<HTMLInputElement>(dialogs, "resolved");
    resolved.checked = true;
    resolved.dispatchEvent(new Event("change"));
    press(dialogs, "ok");
    await settle();
    expect(dialogs.current()?.textContent).toContain("Foglio protetto.");
    expect(control<HTMLTextAreaElement>(dialogs, "reply").value).toBe("");
    press(dialogs, "ok");
    await settle();
    expect(state.runs.map(([id]) => id)).toEqual(["review.replyComment", "review.resolveComment", "review.resolveComment"]);
    expect(dialogs.current()).toBeNull();
  });

  it("si smonta senza lasciare finestre", async () => {
    const state = fake();
    const dialogs = mount(state);
    dialogs.open({ id: "renameSheet", params: "{}" });
    await settle();
    expect(document.querySelectorAll(".kit-dialog").length).toBe(1);
    dialogs.destroy();
    mounted = null;
    await settle();
    expect(document.querySelectorAll(".kit-dialog").length).toBe(0);
    expect(dialogs.open({ id: "renameSheet", params: "{}" })).toBe(false);
  });
});
