// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { resolvedLanguage, t } from "../../../../i18n/strings";
import { frontmatterLanguage } from "./proof";
import { declareClipboard } from "../../../../platform/clipboard";
import { closeContextMenu } from "../../../../ui/menu";
import { caseApplies, expectedOf, playCase, seenOf, TABLE_CONFORMANCE, type ConformanceClipboard, type ConformanceTarget } from "../../../../tabella/conformance";
import { framePointer } from "../../../../tabella/frame/test-support";
import { shownCellText, TableGrid, tableMenu, type TableGridHost } from "./table-grid";
import type { TableData } from "./table-model";

const grids: TableGrid[] = [];

afterEach(() => {
  closeContextMenu();
  for (const grid of grids.splice(0)) {
    grid.destroy();
    grid.element.remove();
  }
});

/// Una griglia con un host che scrive subito: la tabella nuova torna alla
/// griglia come farebbe l'editor dopo la transazione.
function mount(rows: string[][], readOnly = false, language: string | null = null, activate: TableGridHost["activate"] = () => false) {
  const writes: TableData[] = [];
  const left: string[] = [];
  const undo = vi.fn();
  let grid: TableGrid | null = null;
  const host: TableGridHost = {
    write: (next) => {
      writes.push(next);
      grid?.update(next);
      return true;
    },
    readOnly: () => readOnly,
    undo,
    redo: vi.fn(),
    leave: (where) => void left.push(where),
    cellHtml: () => null,
    activate,
    language: () => language,
    focused: vi.fn(),
    changed: vi.fn(),
  };
  grid = new TableGrid(host, { rows, aligns: rows[0]!.map(() => null) });
  grids.push(grid);
  document.body.append(grid.element);
  const root = grid.element.querySelector<HTMLElement>(".tb-grid")!;
  const cell = (row: number, col: number) =>
    root.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`)!;
  return { grid, root, cell, writes, left, undo };
}

function key(target: Element, name: string, init: KeyboardEventInit = {}): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
}

function mouse(target: Element, type: string, init: MouseEventInit = {}): void {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
}

const ROWS = [["Nome", "Voto"], ["Ada", "10"], ["Bea", "9"]];

describe("la griglia", () => {
  it("Mod col clic e Alt col clic su una cella chiedono all'ospite di seguire il link; il clic semplice sceglie", () => {
    const activate = vi.fn(() => true);
    const { cell } = mount(ROWS, false, null, activate);
    mouse(cell(1, 0), "mousedown");
    expect(activate).not.toHaveBeenCalled();
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ...init });
      cell(1, 0).dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    expect(activate).toHaveBeenCalledTimes(3);
  });

  it("disegna celle, lettere delle colonne e numeri delle righe", () => {
    const { root, cell } = mount(ROWS);
    expect(root.getAttribute("role")).toBe("grid");
    expect(cell(0, 0).textContent).toBe("Nome");
    expect(cell(2, 1).textContent).toBe("9");
    expect([...root.querySelectorAll(".tb-letter")].map((el) => el.textContent)).toEqual(["A", "B"]);
    expect([...root.querySelectorAll(".tb-rowhead")].map((el) => el.textContent)).toEqual(["1", "2", "3"]);
    expect(root.getAttribute("aria-activedescendant")).toBe(cell(0, 0).id);
  });

  it("le frecce muovono la cella attiva, e Maiusc allarga la selezione", () => {
    const { grid, root, cell } = mount(ROWS);
    grid.focus("first");
    key(root, "ArrowRight");
    expect(grid.selection.focus).toEqual({ row: 0, col: 1 });
    key(root, "ArrowDown", { shiftKey: true });
    expect(grid.selection).toEqual({ anchor: { row: 0, col: 1 }, focus: { row: 1, col: 1 } });
    expect(cell(0, 1).classList.contains("is-selected")).toBe(true);
    // Come nei fogli di calcolo la cella attiva resta l'àncora.
    expect(cell(0, 1).classList.contains("is-active")).toBe(true);
    expect(cell(1, 1).classList.contains("is-active")).toBe(false);
    expect(cell(1, 0).classList.contains("is-selected")).toBe(false);
  });

  it("un carattere riscrive la cella, e Invio conferma scendendo", () => {
    const { grid, root, cell, writes } = mount(ROWS);
    grid.focus({ row: 1, col: 0 });
    key(root, "x");
    const input = cell(1, 0).querySelector("input")!;
    expect(input.value).toBe("x");
    input.value = "Xena";
    key(input, "Enter");
    expect(writes).toHaveLength(1);
    expect(writes[0]!.rows[1]).toEqual(["Xena", "10"]);
    expect(cell(1, 0).textContent).toBe("Xena");
    expect(cell(1, 0).querySelector("input")).toBeNull();
    expect(grid.selection.focus).toEqual({ row: 2, col: 0 });
  });

  it("Escape annulla la modifica, e il testo resta quello di prima", () => {
    const { grid, root, cell, writes } = mount(ROWS);
    grid.focus({ row: 1, col: 1 });
    key(root, "Enter");
    const input = cell(1, 1).querySelector("input")!;
    expect(input.value).toBe("10");
    input.value = "zzz";
    key(input, "Escape");
    expect(writes).toHaveLength(0);
    expect(cell(1, 1).textContent).toBe("10");
    expect(grid.editing).toBe(false);
  });

  it("con Invio le frecce laterali muovono il cursore; dopo un carattere confermano", () => {
    const { grid, root, cell, writes } = mount(ROWS);
    grid.focus({ row: 1, col: 0 });
    key(root, "Enter");
    key(cell(1, 0).querySelector("input")!, "ArrowLeft");
    expect(grid.editing).toBe(true);
    key(cell(1, 0).querySelector("input")!, "Escape");
    key(root, "q");
    key(cell(1, 0).querySelector("input")!, "ArrowRight");
    expect(grid.editing).toBe(false);
    expect(writes[0]!.rows[1]).toEqual(["q", "10"]);
    expect(grid.selection.focus).toEqual({ row: 1, col: 1 });
  });

  it("Tab dall'ultima cella aggiunge una riga e ci va", () => {
    const { grid, root, writes } = mount(ROWS);
    grid.focus({ row: 2, col: 1 });
    key(root, "Tab");
    expect(writes[0]!.rows).toHaveLength(4);
    expect(grid.selection.focus).toEqual({ row: 3, col: 0 });
    key(root, "Tab", { shiftKey: true });
    expect(grid.selection.focus).toEqual({ row: 2, col: 1 });
  });

  it("la griglia non è una fermata del Tab: ci si arriva dal testo con le frecce", () => {
    const { root } = mount(ROWS);
    expect(root.getAttribute("role")).toBe("grid");
    expect(root.tabIndex).toBe(-1);
  });

  it("Canc svuota le celle selezionate", () => {
    const { grid, root, writes } = mount(ROWS);
    grid.focus({ row: 1, col: 0 });
    key(root, "ArrowRight", { shiftKey: true });
    key(root, "Delete");
    expect(writes[0]!.rows[1]).toEqual(["", ""]);
  });

  it("dai bordi si torna al testo, e Escape lascia la tabella scelta come blocco", () => {
    const { grid, root, left } = mount(ROWS);
    grid.focus("first");
    key(root, "ArrowUp");
    grid.focus("last");
    key(root, "ArrowDown");
    key(root, "Escape");
    expect(left).toEqual(["before", "after", "block"]);
  });

  it("Mod+Z chiede l'annulla all'editor", () => {
    const { grid, root, undo } = mount(ROWS);
    grid.focus("first");
    key(root, "z", { ctrlKey: true });
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("copia in TSV, e incollare oltre il bordo allarga la tabella", () => {
    const { grid, root, writes } = mount(ROWS);
    grid.focus({ row: 1, col: 0 });
    key(root, "ArrowRight", { shiftKey: true });
    const copied = { setData: vi.fn(), getData: () => "" };
    const copy = new Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(copy, "clipboardData", { value: copied });
    root.dispatchEvent(copy);
    expect(copied.setData).toHaveBeenCalledWith("text/plain", "Ada\t10\n");

    grid.focus({ row: 2, col: 1 });
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", { value: { getData: () => "X\tY" } });
    root.dispatchEvent(paste);
    expect(writes[0]!.rows).toEqual([["Nome", "Voto", ""], ["Ada", "10", ""], ["Bea", "X", "Y"]]);
    expect(grid.selection).toEqual({ anchor: { row: 2, col: 1 }, focus: { row: 2, col: 2 } });
  });

  it("una cella copiata da un foglio resta una cella, e il tab di una cella torna com'era", () => {
    const { grid, root, writes } = mount([["Nome", "Voto"], ["a\tb", "10"], ["Bea", "9"]]);
    grid.focus({ row: 1, col: 0 });
    const copied = { setData: vi.fn(), getData: () => "" };
    const copy = new Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(copy, "clipboardData", { value: copied });
    root.dispatchEvent(copy);
    expect(copied.setData).toHaveBeenCalledWith("text/plain", '"a\tb"\n');

    const paste = (text: string) => {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
      root.dispatchEvent(event);
    };
    paste('"a\tb"\n');
    expect(writes[writes.length - 1]!.rows).toEqual([["Nome", "Voto"], ["a\tb", "10"], ["Bea", "9"]]);
    // La cella `prima⏎seconda⇥terza` del foglio dell'app, o di Excel.
    paste('"prima\nseconda\tterza"\n');
    expect(writes[writes.length - 1]!.rows).toEqual([["Nome", "Voto"], ["prima\nseconda\tterza", "10"], ["Bea", "9"]]);
    expect(grid.selection).toEqual({ anchor: { row: 1, col: 0 }, focus: { row: 1, col: 0 } });
  });

  it("il clic sceglie la cella, Maiusc+clic il rettangolo, la lettera la colonna", () => {
    const { grid, root, cell } = mount(ROWS);
    mouse(cell(1, 0), "mousedown");
    expect(grid.selection.focus).toEqual({ row: 1, col: 0 });
    mouse(cell(2, 1), "mousedown", { shiftKey: true });
    expect(grid.selection).toEqual({ anchor: { row: 1, col: 0 }, focus: { row: 2, col: 1 } });
    mouse(root.querySelectorAll(".tb-letter")[1]!, "mousedown");
    expect(grid.selection).toEqual({ anchor: { row: 0, col: 1 }, focus: { row: 2, col: 1 } });
  });

  it("il doppio clic modifica la cella col suo testo", () => {
    const { cell } = mount(ROWS);
    mouse(cell(2, 0), "dblclick");
    expect(cell(2, 0).querySelector("input")?.value).toBe("Bea");
  });

  it("il menu contestuale inserisce una riga sotto, da «Inserisci ▸»", async () => {
    const { cell, writes } = mount(ROWS);
    mouse(cell(1, 0), "contextmenu", { button: 2 });
    const items = () => [...document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
    expect(document.querySelector("#context-menu .menu-head")?.textContent).toContain(t("table.menu.head.cell", { row: 1, column: "Nome" }));
    items().find((button) => button.textContent?.startsWith(t("table.menu.insert")))!.click();
    await vi.waitFor(() => expect(items().some((button) => button.textContent === t("table.menu.sub.row_below"))).toBe(true));
    items().find((button) => button.textContent === t("table.menu.sub.row_below"))!.click();
    expect(writes[0]!.rows).toHaveLength(4);
    expect(writes[0]!.rows[2]).toEqual(["", ""]);
  });

  it("il menu della griglia: appunti in riga, sottomenu, ciò che elimina in fondo e da solo", () => {
    const run = () => {};
    const entry = (id: string, disabled = false) => ({ id, label: id, separator: false, disabled, run });
    const menu = tableMenu([
      entry("table.cut"), entry("table.copy"),
      entry("markdown.table.row.before"), entry("markdown.table.row.after"), entry("markdown.table.column.before"), entry("markdown.table.column.after"),
      entry("markdown.table.row.up", true), entry("markdown.table.row.down"), entry("markdown.table.column.left", true), entry("markdown.table.column.right"),
      entry("markdown.table.row.delete"), entry("markdown.table.column.delete"),
      entry("markdown.table.sort.ascending"), entry("markdown.table.sort.descending"),
      entry("table.align.left"), entry("table.align.center"), entry("table.align.right"), entry("table.align.default"),
      entry("table.clear"),
    ], { align: "center", paste: run });
    expect(menu.clipboard.map((item) => item.label)).toEqual([t("editor_menu.cut"), t("editor_menu.copy"), t("editor_menu.paste")]);
    expect(menu.items.map((item) => `${item.separator ? "— " : ""}${item.label}`)).toEqual([
      t("table.menu.insert"), t("table.menu.move"),
      `— ${t("table.menu.sort")}`, t("table.menu.align"),
      `— ${t("table.menu.clear_cell")}`,
      `— ${t("table.menu.delete_row")}`, t("table.menu.delete_column"),
    ]);
    const move = menu.items[1]!.items as { label: string }[];
    expect(move.map((item) => item.label), "ciò che adesso non vale non si vede").toEqual([t("table.menu.sub.row_down"), t("table.menu.sub.column_right")]);
    const align = menu.items[3]!.items as { label: string; checked?: boolean }[];
    expect(align.find((item) => item.checked)?.label).toBe(t("table.menu.sub.align_center"));
    expect(menu.items.filter((item) => item.danger).length).toBe(2);
    // Il grafico e «Trasforma in foglio» (T52) stanno insieme, prima di ciò che svuota.
    const sheets = tableMenu([entry("table.clear")], { align: null, paste: null, chart: { regenerate: false, run }, sheet: run });
    expect(sheets.items.map((item) => `${item.separator ? "— " : ""}${item.label}`)).toEqual([
      "Grafico da questa tabella", "Trasforma in foglio", `— ${t("table.menu.clear_cell")}`,
    ]);
    const onlySheet = tableMenu([], { align: null, paste: null, sheet: run });
    expect(onlySheet.items.map((item) => `${item.separator ? "— " : ""}${item.label}`)).toEqual(["Trasforma in foglio"]);
    const reading = tableMenu([entry("table.cut", true), entry("table.copy")], { align: null, paste: null });
    expect(reading.clipboard.map((item) => item.label)).toEqual([t("editor_menu.copy")]);
    expect(reading.items).toEqual([]);
  });

  it("taglia dal menu segna le celle copiate, e l'incolla dopo le sposta in un passo", async () => {
    let release: () => void = () => {};
    const copied: string[] = [];
    const undeclare = declareClipboard((text) => {
      copied.push(text);
      return new Promise<void>((resolve) => (release = resolve));
    });
    try {
      const { grid, root, cell, writes } = mount(ROWS);
      grid.focus({ row: 1, col: 0 });
      mouse(cell(1, 0), "contextmenu", { button: 2 });
      [...document.querySelectorAll<HTMLButtonElement>("#context-menu [role=menuitem]")]
        .find((button) => button.textContent?.startsWith(t("table.menu.cut")))!.click();
      // La parte premuta della barra si fa d'accento, poi il menu si chiude e
      // il gesto si fa.
      await vi.waitFor(() => expect(copied).toHaveLength(1));
      grid.focus({ row: 2, col: 1 });
      release();
      await Promise.resolve();
      await Promise.resolve();
      expect(copied).toEqual(["Ada\n"]);
      // Il taglio non svuota: segna, finché non si incolla.
      expect(writes).toHaveLength(0);
      expect(cell(1, 0).classList.contains("is-cut")).toBe(true);
      const paste = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(paste, "clipboardData", { value: { getData: (type: string) => (type === "text/plain" ? "Ada\n" : "") } });
      root.dispatchEvent(paste);
      expect(writes).toHaveLength(1);
      expect(writes[0]!.rows).toEqual([["Nome", "Voto"], ["", "10"], ["Bea", "Ada"]]);
      expect(cell(1, 0).classList.contains("is-cut")).toBe(false);
    } finally {
      undeclare();
    }
  });

  it("taglia dal menu non svuota niente se la tabella è cambiata prima degli appunti", async () => {
    let release: () => void = () => {};
    const undeclare = declareClipboard(() => new Promise<void>((resolve) => (release = resolve)));
    try {
      const { grid, cell, writes } = mount(ROWS);
      grid.focus({ row: 1, col: 0 });
      mouse(cell(1, 0), "contextmenu", { button: 2 });
      [...document.querySelectorAll<HTMLButtonElement>("#context-menu [role=menuitem]")]
        .find((button) => button.textContent?.startsWith(t("table.menu.cut")))!.click();
      grid.update({ rows: [["Nome", "Voto"], ["Cleo", "8"]], aligns: [null, null] });
      release();
      await Promise.resolve();
      await Promise.resolve();
      expect(writes).toHaveLength(0);
    } finally {
      undeclare();
    }
  });

  it("copia e taglia dal menu che non riescono lo dicono, e il taglio non segna niente", async () => {
    const undeclare = declareClipboard(() => Promise.reject(new Error("negato")));
    try {
      const { grid, cell } = mount(ROWS);
      for (const label of [t("table.menu.cut"), t("table.menu.copy")]) {
        grid.focus({ row: 1, col: 0 });
        mouse(cell(1, 0), "contextmenu", { button: 2 });
        [...document.querySelectorAll<HTMLButtonElement>("#context-menu [role=menuitem]")]
          .find((button) => button.textContent?.startsWith(label))!.click();
        await vi.waitFor(() => expect(document.body.textContent).toContain(t("editor_menu.copy_failed")));
        for (const toast of document.querySelectorAll(".toast")) toast.remove();
        expect(cell(1, 0).classList.contains("is-cut")).toBe(false);
      }
    } finally {
      undeclare();
    }
  });

  it("l'ordine e la somma leggono i numeri nella lingua della nota, anche in grassetto", () => {
    const rows = [["n"], ["1.234"], ["5"], ["**3**"], [""]];
    const { grid, root, writes } = mount(rows, false, "it");
    grid.focus({ row: 4, col: 0 });
    key(root, "=", { altKey: true, code: "Equal" });
    expect(writes[0]!.rows[4]).toEqual(["1.242"]);
    grid.runAction("markdown.table.sort.ascending");
    expect(writes[1]!.rows.map((row) => row[0])).toEqual(["n", "**3**", "5", "1.234", "1.242"]);
    const { grid: english, writes: written } = mount([["n"], ["5"], ["1.234"]], false, "en");
    english.focus({ row: 1, col: 0 });
    english.runAction("markdown.table.sort.ascending");
    expect(written[0]!.rows.map((row) => row[0])).toEqual(["n", "1.234", "5"]);
  });

  it("il menu e «Link» valgono sulla cella attiva, non sull'ultima toccata", () => {
    const { grid, root, cell } = mount(ROWS);
    grid.focus({ row: 1, col: 0 });
    mouse(cell(2, 1), "mousedown", { shiftKey: true });
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    key(root, "ContextMenu");
    expect(document.querySelector("#context-menu .menu-head")?.textContent)
      .toContain(t("table.menu.head.cell", { row: 1, column: "Nome" }));
    closeContextMenu();
    expect(grid.runAction("markdown.link")).toBe(true);
    expect(cell(1, 0).querySelector("input")?.value).toBe("[Ada]()");
    expect(cell(2, 1).querySelector("input")).toBeNull();
  });

  it("con più intervalli i formati valgono su tutti, in un passo; righe e colonne no", () => {
    const { grid, cell, writes } = mount(ROWS);
    grid.focus({ row: 1, col: 0 });
    mouse(cell(2, 1), "mousedown", { ctrlKey: true });
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(grid.runAction("markdown.bold")).toBe(true);
    expect(writes).toHaveLength(1);
    const [, first, second] = writes[0]!.rows;
    expect([first![0], first![1], second![0]]).toEqual(["**Ada**", "10", "Bea"]);
    expect(second![1]).toMatch(/^\*\*.*\*\*$/);
    expect(grid.actionState("markdown.bold").active).toBe(true);
    expect(grid.runAction("markdown.clear")).toBe(true);
    expect(writes[1]!.rows).toEqual(ROWS);
    grid.runAction("markdown.table.row.delete");
    expect(writes).toHaveLength(2);
    grid.runAction("markdown.table.sort.descending");
    expect(writes).toHaveLength(3);
  });

  it("in sola lettura si seleziona e si copia, ma non si scrive", () => {
    const { grid, root, cell, writes } = mount(ROWS, true);
    grid.focus({ row: 1, col: 0 });
    key(root, "x");
    expect(cell(1, 0).querySelector("input")).toBeNull();
    key(root, "Delete");
    expect(writes).toHaveLength(0);
    expect(grid.actionState("markdown.bold")).toEqual({ enabled: false, active: false });
    expect(grid.runAction("markdown.bold")).toBe(false);
  });
});

describe("le azioni della barra sulla griglia", () => {
  it("il grassetto avvolge le celle selezionate e si vede premuto", () => {
    const { grid, writes } = mount(ROWS);
    grid.focus({ row: 1, col: 0 });
    expect(grid.actionState("markdown.bold")).toEqual({ enabled: true, active: false });
    expect(grid.runAction("markdown.bold")).toBe(true);
    expect(writes[0]!.rows[1]).toEqual(["**Ada**", "10"]);
    expect(grid.actionState("markdown.bold").active).toBe(true);
  });

  it("il link della cella protegge le parentesi di etichetta e indirizzo (D02, D25)", () => {
    const { grid, cell } = mount([["Nome", "Sito"], ["a[b", "https://example.com/a)"]]);
    grid.focus({ row: 1, col: 0 });
    expect(grid.runAction("markdown.link")).toBe(true);
    expect(cell(1, 0).querySelector("input")!.value).toBe("[a\\[b]()");
    grid.focus({ row: 1, col: 1 });
    expect(grid.runAction("markdown.link")).toBe(true);
    expect(cell(1, 1).querySelector("input")!.value).toBe("[](https://example.com/a%29)");
  });

  it("le operazioni di tabella valgono dove hanno senso, le altre sono spente", () => {
    const { grid } = mount(ROWS);
    grid.focus({ row: 1, col: 0 });
    expect(grid.actionState("markdown.table.row.up").enabled).toBe(false);
    expect(grid.actionState("markdown.table.row.down").enabled).toBe(true);
    expect(grid.actionState("markdown.heading.1")).toEqual({ enabled: false, active: null });
    expect(grid.actionState("markdown.table")).toEqual({ enabled: false, active: null });
    grid.focus({ row: 2, col: 0 });
    expect(grid.actionState("markdown.table.row.up").enabled).toBe(true);
  });

  it("eliminare una riga lascia la selezione su una riga che c'è", () => {
    const { grid, writes } = mount(ROWS);
    grid.focus({ row: 2, col: 1 });
    expect(grid.runAction("markdown.table.row.delete")).toBe(true);
    expect(writes[0]!.rows).toEqual([["Nome", "Voto"], ["Ada", "10"]]);
    expect(grid.selection.focus).toEqual({ row: 1, col: 1 });
  });

  it("la maniglia segue la lingua della nota: «Mar» in una nota inglese è marzo anche con Fub in italiano", () => {
    expect(resolvedLanguage()).toMatch(/^it/);
    const english = frontmatterLanguage(EditorState.create({ doc: "---\nlang: en-GB\n---\n\n| Month | Hours |\n" }));
    expect(english).toBe("en-GB");
    const rows = [["Month", "Hours"], ["Mar", "8"], ["", "7"]];
    const { grid, writes } = mount(rows, false, english);
    grid.focus({ row: 1, col: 0 });
    framePointer(grid.element, { kind: "fill-double" });
    expect(writes[writes.length - 1]!.rows[2]![0]).toBe("Apr");
    // Senza lingua nella nota vale quella di Fub: «Mar» è martedì.
    const { grid: italian, writes: written } = mount(rows.map((row) => [...row]));
    italian.focus({ row: 1, col: 0 });
    framePointer(italian.element, { kind: "fill-double" });
    expect(written[written.length - 1]!.rows[2]![0]).toBe("Mer");
  });
});

describe("la prova comune della Tabella, sul Markdown", () => {
  const caps = { insertRows: true, deleteRows: true, moveRows: true, insertColumns: true, deleteColumns: true, moveColumns: true, sort: true, align: true, merge: false, headerRows: 1 };
  const target: ConformanceTarget = { mode: "sheet", caps, bounded: true, delegates: false };
  const clipboard = (kind: "cut" | "copy" | "paste", store: ConformanceClipboard) => {
    const event = new Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: {
        setData: (type: string, value: string) => {
          if (type === "text/plain") store.text = value;
          if (type === "text/html") store.html = value;
        },
        getData: (type: string) => (type === "text/plain" ? store.text : type === "text/html" ? store.html : ""),
      },
    });
    (document.activeElement ?? document.body).dispatchEvent(event);
  };
  afterEach(() => {
    vi.useRealTimers();
  });
  for (const test of TABLE_CONFORMANCE) {
    it.runIf(caseApplies(test, target))(test.name, async () => {
      if (test.today) {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(test.today));
      }
      const { grid, writes } = mount(test.rows.map((row) => [...row]));
      grid.focus("first");
      const seen = await playCase(test, {
        key: (name, init) => key(document.activeElement ?? document.body, name, init),
        command: (id) => void grid.runAction(id),
        pointer: (gesture) => framePointer(grid.element, gesture),
        edits: () => writes.length,
        clipboard,
        cells: () => grid.data.rows.map((row) => [...row]),
        active: () => ({ row: grid.active.row, column: grid.active.col }),
        range: () => {
          const { anchor, focus } = grid.selection;
          return { r0: Math.min(anchor.row, focus.row), c0: Math.min(anchor.col, focus.col), r1: Math.max(anchor.row, focus.row), c1: Math.max(anchor.col, focus.col) };
        },
        cut: () => {
          const marked = [...grid.element.querySelectorAll<HTMLElement>(".tb-cell.is-cut")];
          if (marked.length === 0) return null;
          const rows = marked.map((cell) => Number(cell.dataset.row));
          const columns = marked.map((cell) => Number(cell.dataset.col));
          return { r0: Math.min(...rows), c0: Math.min(...columns), r1: Math.max(...rows), c1: Math.max(...columns) };
        },
        ranges: () => grid.element.querySelectorAll(".tb-sel").length,
      });
      const expected = expectedOf(test, target);
      expect(seenOf(seen, expected)).toEqual(expected);
    });
  }
});

describe("le celle scelte per la somma della banda (T55)", () => {
  it("una cella sola non dà niente; con più celle il testo mostrato, senza l'intestazione e senza le enfasi", () => {
    const { grid } = mount([["Voce", "Speso"], ["Allestimento", "**1.240**"], ["Trasporti", " 860 "], ["Stampa", ""]]);
    grid.restore({ anchor: { row: 1, col: 1 }, focus: { row: 1, col: 1 } }, true);
    expect(grid.selectedValues()).toBeNull();
    grid.restore({ anchor: { row: 0, col: 1 }, focus: { row: 3, col: 1 } }, true);
    expect([...grid.selectedValues()!]).toEqual(["1.240", "860", ""]);
  });

  it("legge le celle di adesso, non quelle di quando la tabella era un'altra", () => {
    const { grid } = mount([["A"], ["1"], ["2"]]);
    grid.restore({ anchor: { row: 1, col: 0 }, focus: { row: 2, col: 0 } }, true);
    grid.update({ rows: [["A"], ["5"], ["6"]], aligns: [null] });
    expect([...grid.selectedValues()!]).toEqual(["5", "6"]);
  });

  it("le enfasi attorno a tutto il testo non contano, quelle in mezzo sì", () => {
    expect(shownCellText(" **_1.200_** ")).toBe("1.200");
    expect(shownCellText("`42`")).toBe("42");
    expect(shownCellText("1 **e** 2")).toBe("1 **e** 2");
    expect(shownCellText("**")).toBe("**");
    expect(shownCellText("**A** e **B**")).toBe("**A** e **B**");
    expect(shownCellText("`a` e `b`")).toBe("`a` e `b`");
  });

  it("due tratti formattati non sono uno solo: il testo fra i due resta com'è", () => {
    expect(shownCellText("**A** e **B**")).toBe("**A** e **B**");
    expect(shownCellText("*A* e *B*")).toBe("*A* e *B*");
    expect(shownCellText("`A` e `B`")).toBe("`A` e `B`");
    expect(shownCellText("~~10~~ e ~~20~~")).toBe("~~10~~ e ~~20~~");
    expect(shownCellText("====")).toBe("====");
  });

  it("il testo barrato non è un valore: non conta", () => {
    expect(shownCellText("~~100~~")).toBe("");
    expect(shownCellText("**~~1.240~~**")).toBe("");
    expect(shownCellText("~~100~~ 120")).toBe("~~100~~ 120");
    expect(shownCellText("~~100~~ e ~~120~~")).toBe("~~100~~ e ~~120~~");
  });
});
