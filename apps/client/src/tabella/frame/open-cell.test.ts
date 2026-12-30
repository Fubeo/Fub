// @vitest-environment happy-dom
// La cella aperta con un ospite che non prende le battute (`draft` assente), e
// dove finisce una cella quando la tabella cambia.
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n/strings";
import type { TableEdit } from "../adapter";
import type { Cell } from "../navigation";
import { TableFrame } from "./frame";
import { endComposition, followCell, openField, outsideText } from "./open-cell";

const frames: TableFrame[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const frame of frames.splice(0)) {
    frame.destroy();
    frame.element.remove();
  }
});

function mount(rows: string[][], options: { draft?: boolean; fieldHistory?: (event: KeyboardEvent) => boolean } = {}) {
  const edits: TableEdit[] = [];
  const notices: string[] = [];
  const openMenu = vi.fn();
  const write = (edit: TableEdit) => {
    if (edit.kind === "set") for (const block of edit.blocks) rows[block.row]![block.column] = block.rows[0]![0]!;
    else if (edit.kind === "clear") {
      for (let r = edit.range.r0; r <= edit.range.r1; r++) for (let c = edit.range.c0; c <= edit.range.c1; c++) rows[r]![c] = "";
    }
    frame.update();
    return true;
  };
  const draft = vi.fn(write);
  const frame = new TableFrame({
    size: () => ({ rows: rows.length, columns: rows[0]!.length }),
    cellText: (row, column) => rows[row]?.[column] ?? "",
    caps: () => ({
      insertRows: true, deleteRows: true, moveRows: true, insertColumns: true, deleteColumns: true,
      moveColumns: true, sort: true, align: true, merge: false, headerRows: 1,
    }),
    readOnly: () => false,
    notice: (text) => void notices.push(text),
    openMenu,
    apply: (edit) => {
      edits.push(edit);
      return write(edit);
    },
    ...(options.draft ? { draft } : {}),
    undo: () => {},
    redo: () => {},
    ...(options.fieldHistory ? { fieldHistory: options.fieldHistory } : {}),
    leave: () => {},
    writeClipboard: async () => {},
  });
  frames.push(frame);
  document.body.append(frame.element);
  const input = () => frame.element.querySelector<HTMLInputElement>(".tb-input");
  return { frame, rows, edits, draft, notices, openMenu, input };
}

function typeIn(field: HTMLInputElement, value: string, isComposing = false): void {
  field.value = value;
  field.setSelectionRange(value.length, value.length);
  field.dispatchEvent(new InputEvent("input", {
    inputType: isComposing ? "insertCompositionText" : "insertText",
    isComposing,
    bubbles: true,
  }));
}

describe("un ospite senza `draft`", () => {
  it("la cella cambiata da fuori: ciò che si scrive resta e lo si dice; Invio lo scrive", () => {
    const { frame, rows, edits, notices, input } = mount([["A"], ["uno"], ["due"]]);
    frame.beginEditing({ row: 1, column: 0 }, "mio");
    rows[1]![0] = "loro";
    frame.update();
    expect(edits).toEqual([]);
    expect(input()!.value).toBe("mio");
    expect(notices).toEqual([t("table.cell.outside", { text: "loro" })]);
    frame.confirm();
    expect(rows).toEqual([["A"], ["mio"], ["due"]]);
  });

  it("la riga della cella tolta da fuori: nessuna scrittura, e l'avviso ha il testo", () => {
    const { frame, rows, edits, notices, input } = mount([["A"], ["uno"], ["due"]]);
    frame.beginEditing({ row: 1, column: 0 }, "mio");
    rows.splice(1, 1);
    frame.update();
    expect(input()).toBeNull();
    expect(edits).toEqual([]);
    expect(notices).toEqual([t("table.cell.gone", { text: "mio" })]);
  });

  it("due righe scambiate da fuori: il campo segue la sua", () => {
    const { frame, rows, input } = mount([["A"], ["uno"], ["due"], ["tre"]]);
    frame.beginEditing({ row: 1, column: 0 }, "mio");
    const field = input();
    rows.splice(1, 3, ["due"], ["tre"], ["uno"]);
    frame.update();
    expect(input()).toBe(field);
    expect(field!.parentElement!.dataset.row).toBe("3");
    frame.confirm();
    expect(rows).toEqual([["A"], ["due"], ["tre"], ["mio"]]);
    expect([...frame.element.querySelectorAll(".tb-cell")].map((cell) => cell.textContent)).toEqual(["A", "due", "tre", "mio"]);
  });
});

describe("la cella aperta da un tasto che scrive il browser", () => {
  const trusted = (frame: TableFrame, key: string) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    Object.defineProperty(event, "isTrusted", { value: true });
    frame.focus({ row: 1, column: 0 });
    (document.activeElement ?? document.body).dispatchEvent(event);
  };
  const compose = (field: HTMLInputElement, kind: string) => field.dispatchEvent(new CompositionEvent(kind, { bubbles: true }));

  for (const draft of [true, false]) {
    it(`un accento annullato non cancella la cella${draft ? "" : ", nemmeno senza `draft`"}`, () => {
      const { frame, rows, edits, draft: drafts, notices, input } = mount([["A"], ["Ada"]], { draft });
      trusted(frame, "Dead");
      const field = input()!;
      expect(field.value).toBe("");
      expect(rows[1]![0]).toBe("Ada");
      compose(field, "compositionstart");
      typeIn(field, "^", true);
      typeIn(field, "", true);
      compose(field, "compositionend");
      typeIn(field, "");
      expect(field.value).toBe("");
      rows[1]![0] = "Ada B.";
      frame.update();
      expect(field.value).toBe("");
      frame.confirm();
      expect(rows[1]![0]).toBe("Ada B.");
      expect(frame.element.querySelector('[data-row="1"][data-col="0"]')!.textContent).toBe("Ada B.");
      expect([drafts.mock.calls.length, edits, notices]).toEqual([0, [], []]);
    });
  }

  it("la prima lettera è una battuta sola, e un testo scritto e poi tolto svuota la cella", () => {
    const { frame, rows, draft, input } = mount([["A"], ["Ada"]], { draft: true });
    trusted(frame, "a");
    typeIn(input()!, "a");
    expect(draft).toHaveBeenCalledTimes(1);
    expect(rows[1]![0]).toBe("a");
    typeIn(input()!, "");
    frame.confirm();
    expect(rows[1]![0]).toBe("");
  });

  it("dopo un accento annullato si può comporre e scrivere, al posto del testo di prima", () => {
    const { frame, rows, input } = mount([["A"], ["Ada"]], { draft: true });
    trusted(frame, "Dead");
    const field = input()!;
    compose(field, "compositionstart");
    compose(field, "compositionend");
    compose(field, "compositionstart");
    typeIn(field, "ê", true);
    compose(field, "compositionend");
    expect(rows[1]![0]).toBe("ê");
    frame.confirm();
    expect(rows[1]![0]).toBe("ê");
  });
});

describe("gli avvisi della cella aperta", () => {
  it("composizione in corso, tre cambi da fuori della cella: un solo `table.cell.outside`", () => {
    const { frame, rows, notices, input } = mount([["A"], ["uno"]], { draft: true });
    frame.beginEditing({ row: 1, column: 0 });
    const field = input()!;
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    typeIn(field, "mi", true);
    rows[1]![0] = "a";
    frame.update();
    rows[1]![0] = "ab";
    frame.update();
    rows[1]![0] = "abc";
    frame.update();
    expect(field.value).toBe("mi");
    expect(notices).toEqual([t("table.cell.outside", { text: "a" })]);
  });

  it("testo scritto e mandato, poi cambiato da fuori: avvisa; senza scrivere altro tace; riscritto e ricambiato avvisa ancora", () => {
    const { frame, rows, notices, input } = mount([["A"], ["uno"]], { draft: true });
    frame.beginEditing({ row: 1, column: 0 });
    const field = input()!;
    typeIn(field, "mio");
    expect(rows[1]![0]).toBe("mio");
    rows[1]![0] = "loro";
    frame.update();
    expect(field.value).toBe("loro");
    expect(notices).toEqual([t("table.cell.replaced", { text: "mio" })]);
    rows[1]![0] = "loro2";
    frame.update();
    expect(field.value).toBe("loro2");
    expect(notices).toEqual([t("table.cell.replaced", { text: "mio" })]);
    typeIn(field, "ancora");
    expect(rows[1]![0]).toBe("ancora");
    rows[1]![0] = "altri";
    frame.update();
    expect(field.value).toBe("altri");
    expect(notices).toEqual([
      t("table.cell.replaced", { text: "mio" }),
      t("table.cell.replaced", { text: "ancora" }),
    ]);
  });

  it("cella aperta senza scrivere, cambiata da fuori: nessun avviso e il campo prende il testo di fuori", () => {
    const { frame, rows, notices, input } = mount([["A"], ["uno"]], { draft: true });
    frame.beginEditing({ row: 1, column: 0 });
    rows[1]![0] = "loro";
    frame.update();
    expect(input()!.value).toBe("loro");
    expect(notices).toEqual([]);
  });

  it("testo scritto uguale a quello di fuori: nessun avviso", () => {
    const { frame, rows, notices, input } = mount([["A"], ["uno"]], { draft: true });
    frame.beginEditing({ row: 1, column: 0 });
    const field = input()!;
    typeIn(field, " due ");
    rows[1]![0] = "due";
    frame.update();
    expect(field.value).toBe("due");
    expect(notices).toEqual([]);
    typeIn(field, "tre");
    rows[1]![0] = "tre";
    frame.update();
    expect(field.value).toBe("tre");
    expect(notices).toEqual([]);
  });

  it("confermata, riaperta, riscritta e cambiata da fuori: l'avviso torna", () => {
    const { frame, rows, notices, input } = mount([["A"], ["uno"]], { draft: true });
    frame.beginEditing({ row: 1, column: 0 });
    typeIn(input()!, "mio");
    rows[1]![0] = "loro";
    frame.update();
    expect(notices).toEqual([t("table.cell.replaced", { text: "mio" })]);
    frame.confirm();
    frame.beginEditing({ row: 1, column: 0 });
    typeIn(input()!, "secondo");
    rows[1]![0] = "altro";
    frame.update();
    expect(notices).toEqual([
      t("table.cell.replaced", { text: "mio" }),
      t("table.cell.replaced", { text: "secondo" }),
    ]);
  });

  it("Ctrl+; nel campo aperto conta come scritto quando la riga sparisce", () => {
    const { frame, rows, notices, input } = mount([["A"], ["uno"], ["due"]], { draft: true });
    frame.beginEditing({ row: 1, column: 0 });
    const field = input()!;
    field.dispatchEvent(new KeyboardEvent("keydown", { key: ";", ctrlKey: true, bubbles: true, cancelable: true }));
    const dated = field.value;
    expect(dated).not.toBe("uno");
    rows.splice(1, 1);
    frame.update();
    expect(notices).toEqual([t("table.cell.gone", { text: dated })]);
  });
});

describe("endComposition", () => {
  it("composizione annullata con cambio da fuori: prende il testo di fuori e non scrive", () => {
    const editing = openField({ row: 1, column: 0 }, "edit", "old", undefined, null);
    editing.composing = true;
    editing.input.value = "olda";
    expect(outsideText(editing, "remote")).toEqual({ key: "table.cell.outside", text: "remote" });
    editing.input.value = "old";
    editing.composing = false;
    expect(endComposition(editing)).toBe(false);
    expect(editing.input.value).toBe("remote");
    expect(editing.settled).toBe("remote");
    expect(editing.typed).toBe(false);
    editing.life.close();
  });

  it("composizione conclusa con cambio da fuori: dice di scrivere il testo composto", () => {
    const editing = openField({ row: 1, column: 0 }, "edit", "old", undefined, null);
    editing.composing = true;
    editing.input.value = "olda";
    outsideText(editing, "remote");
    editing.composing = false;
    expect(endComposition(editing)).toBe(true);
    expect(editing.input.value).toBe("olda");
    editing.life.close();
  });

  it("composizione annullata senza cambio da fuori, con spazio in coda tagliato dalla nota: campo e cursore intatti", () => {
    const editing = openField({ row: 1, column: 0 }, "edit", "", undefined, null);
    editing.input.value = "uno ";
    editing.settled = "uno ";
    editing.seen = "uno";
    editing.input.setSelectionRange(2, 2);
    editing.composing = false;
    expect(endComposition(editing)).toBe(false);
    expect(editing.input.value).toBe("uno ");
    expect([editing.input.selectionStart, editing.input.selectionEnd]).toEqual([2, 2]);
    editing.life.close();
  });

  it("input con isComposing falso prima di compositionend non chiama draft e il campo prende il testo di fuori", () => {
    const { frame, rows, draft, input } = mount([["A"], ["old"]], { draft: true });
    frame.beginEditing({ row: 1, column: 0 });
    const field = input()!;
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    typeIn(field, "olda", true);
    rows[1]![0] = "remote";
    frame.update();
    typeIn(field, "old", false);
    field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    expect(draft).not.toHaveBeenCalled();
    expect(field.value).toBe("remote");
    expect(rows).toEqual([["A"], ["remote"]]);
  });
});

describe("gli altri intervalli e il tasto destro senza cella scelta", () => {
  it("la cella aperta si sposta: gli altri intervalli si svuotano e Canc svuota solo la cella scelta", () => {
    const { frame, rows, input } = mount([["A"], ["r1"], ["r2"], ["r3"]], { draft: true });
    const grid = frame.element.querySelector<HTMLElement>(".tb-grid")!;
    const cell = (row: number) => grid.querySelector<HTMLElement>(`.tb-cell[data-row="${row}"][data-col="0"]`)!;
    frame.focus({ row: 1, column: 0 });
    cell(2).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    cell(3).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, shiftKey: true }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(frame.ranges).toEqual([{ r0: 1, c0: 0, r1: 1, c1: 0 }, { r0: 2, c0: 0, r1: 3, c1: 0 }]);

    grid.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
    const field = input()!;
    expect(field.value).toBe("r2");

    rows.splice(1, 0, ["nuova"]);
    frame.update();
    expect(frame.ranges).toEqual([{ r0: 3, c0: 0, r1: 3, c1: 0 }]);

    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    grid.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    expect(rows).toEqual([["A"], ["nuova"], ["r1"], [""], ["r3"]]);
  });

  it("senza cella scelta il tasto destro su riga, colonna o angolo sceglie quelli; con selezione già scelta la tiene", () => {
    const { frame, rows } = mount([["A", "B"], ["r1", "c1"], ["r2", "c2"], ["r3", "c3"]], { draft: true });
    const grid = frame.element.querySelector<HTMLElement>(".tb-grid")!;
    const disappear = () => {
      frame.beginEditing({ row: 2, column: 0 }, "mio");
      rows.splice(2, 1);
      frame.update();
      expect(frame.chosen).toBe(false);
    };

    disappear();
    const rowHead = grid.querySelector<HTMLElement>('.tb-rowhead[data-row="1"]')!;
    rowHead.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 2 }));
    rowHead.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }));
    expect(frame.chosen).toBe(true);
    expect(frame.range).toEqual({ r0: 1, c0: 0, r1: 1, c1: 1 });

    // Con selezione già scelta, il tasto destro su un'intestazione la tiene com'è.
    const letter = grid.querySelector<HTMLElement>('.tb-letter[data-col="1"]')!;
    letter.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 2 }));
    letter.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }));
    expect(frame.range).toEqual({ r0: 1, c0: 0, r1: 1, c1: 1 });

    // Sulla colonna e sull'angolo quando nessuna cella è scelta.
    rows.splice(2, 0, ["r2", "c2"]);
    frame.update();
    disappear();
    grid.querySelector<HTMLElement>('.tb-letter[data-col="1"]')!
      .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }));
    expect(frame.range).toEqual({ r0: 0, c0: 1, r1: 2, c1: 1 });

    rows.splice(2, 0, ["r2", "c2"]);
    frame.update();
    disappear();
    grid.querySelector<HTMLElement>(".tb-corner")!
      .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }));
    expect(frame.range).toEqual({ r0: 0, c0: 0, r1: 2, c1: 1 });
  });
});

it("il tocco lungo su un'altra cella conferma quella aperta prima del menu", () => {
  vi.useFakeTimers();
  const { frame, rows, openMenu } = mount([["A"], ["uno"], ["due"]]);
  frame.beginEditing({ row: 1, column: 0 }, "mio");
  openMenu.mockImplementation(() => expect(rows[1]).toEqual(["mio"]));
  const touch = new MouseEvent("pointerdown", { bubbles: true, clientX: 5, clientY: 5 });
  Object.defineProperty(touch, "pointerType", { value: "touch" });
  frame.element.querySelector('.tb-cell[data-row="2"]')!.dispatchEvent(touch);
  vi.advanceTimersByTime(1000);
  expect(openMenu).toHaveBeenCalledTimes(1);
  expect(rows[1]).toEqual(["mio"]);
});

it("il tocco lungo dentro il campo aperto lo lascia aperto e non apre il menu", () => {
  vi.useFakeTimers();
  const { frame, rows, openMenu, input } = mount([["A"], ["uno"], ["due"]]);
  frame.beginEditing({ row: 1, column: 0 }, "mio");
  const field = input()!;
  const touch = new MouseEvent("pointerdown", { bubbles: true, clientX: 5, clientY: 5 });
  Object.defineProperty(touch, "pointerType", { value: "touch" });
  field.dispatchEvent(touch);
  vi.advanceTimersByTime(1000);
  expect(frame.editing).toBe(true);
  expect(input()).toBe(field);
  expect(openMenu).not.toHaveBeenCalled();
  expect(rows[1]).toEqual(["uno"]);
});

describe("followCell", () => {
  const before = [["A", "B"], ["1", "2"], ["3", "4"]];

  it("segue la riga e la colonna", () => {
    expect(followCell(before, [["A", "B"], ["x", "y"], ["1", "2"], ["3", "4"]], { row: 1, column: 1 }, 1)).toEqual({ row: 2, column: 1 });
    expect(followCell(before, [["n", "A", "B"], ["n", "1", "2"], ["n", "3", "4"]], { row: 1, column: 1 }, 1)).toEqual({ row: 1, column: 2 });
  });

  it("rinuncia con righe e colonne cambiate insieme, e fra intestazione e corpo", () => {
    expect(followCell(before, [["A", "B", ""], ["1", "2", ""], ["3", "4", ""], ["", "", ""]], { row: 1, column: 1 }, 1)).toBeNull();
    expect(followCell(before, [["1", "2"], ["3", "4"]], { row: 1, column: 1 }, 1)).toBeNull();
  });

  const H = ["A", "B"];
  const cases: readonly (readonly [string, readonly (readonly string[])[], readonly (readonly string[])[], Cell, Cell | null])[] = [
    [
      "prima riga tolta e una aggiunta in fondo",
      [H, ["uno", "due"], ["x", "tre"], ["c", "d"]],
      [H, ["x", "tre"], ["c", "d"], ["n", "m"]],
      { row: 2, column: 0 },
      { row: 1, column: 0 },
    ],
    [
      "riga aggiunta sopra e cella vicina della riga aperta cambiata",
      [H, ["uno", "due"], ["x", "tre"]],
      [H, ["nuova", "riga"], ["uno", "due"], ["x", "TRE"]],
      { row: 2, column: 0 },
      { row: 3, column: 0 },
    ],
    [
      "cambia soltanto la cella aperta",
      [H, ["uno", "due"], ["x", "tre"]],
      [H, ["uno", "due"], ["y", "tre"]],
      { row: 2, column: 0 },
      { row: 2, column: 0 },
    ],
    [
      "la riga aperta viene tolta",
      [H, ["uno", "due"], ["x", "tre"], ["c", "d"]],
      [H, ["uno", "due"], ["c", "d"]],
      { row: 2, column: 0 },
      null,
    ],
    [
      "la riga aperta viene tolta e ne arriva una in fondo",
      [H, ["uno", "due"], ["x", "tre"], ["c", "d"]],
      [H, ["uno", "due"], ["c", "d"], ["n", "m"]],
      { row: 2, column: 0 },
      null,
    ],
    [
      "righe gemelle, riga aggiunta in cima (la seconda gemella)",
      [H, ["", ""], ["a", "b"], ["", ""]],
      [H, ["n", "m"], ["", ""], ["a", "b"], ["", ""]],
      { row: 3, column: 1 },
      { row: 4, column: 1 },
    ],
    [
      "righe gemelle, riga aggiunta in cima (la prima gemella)",
      [H, ["", ""], ["a", "b"], ["", ""]],
      [H, ["n", "m"], ["", ""], ["a", "b"], ["", ""]],
      { row: 1, column: 1 },
      { row: 2, column: 1 },
    ],
    [
      "due righe scambiate",
      [H, ["uno", "due"], ["x", "tre"]],
      [H, ["x", "tre"], ["uno", "due"]],
      { row: 2, column: 1 },
      { row: 1, column: 1 },
    ],
    [
      "colonna aggiunta a sinistra",
      [H, ["uno", "due"]],
      [["N", "A", "B"], ["", "uno", "due"]],
      { row: 1, column: 0 },
      { row: 1, column: 1 },
    ],
    [
      "due colonne scambiate",
      [H, ["uno", "due"]],
      [["B", "A"], ["due", "uno"]],
      { row: 1, column: 0 },
      { row: 1, column: 1 },
    ],
    [
      "la colonna aperta viene tolta",
      [["A", "B", "C"], ["1", "2", "3"]],
      [["A", "C"], ["1", "3"]],
      { row: 1, column: 1 },
      null,
    ],
    [
      "riga e colonna aggiunte insieme",
      [H, ["uno", "due"]],
      [["A", "B", "C"], ["uno", "due", "tre"], ["c", "d", "e"]],
      { row: 1, column: 0 },
      null,
    ],
    [
      "cella d'intestazione rinominata mentre è aperta",
      [H, ["uno", "due"]],
      [["Z", "B"], ["uno", "due"]],
      { row: 0, column: 0 },
      { row: 0, column: 0 },
    ],
    [
      "tutto riscritto con la stessa misura, intestazione compresa",
      [H, ["uno", "due"], ["x", "tre"], ["c", "d"]],
      [["P", "Q"], ["1", "2"], ["3", "4"], ["5", "6"]],
      { row: 2, column: 0 },
      null,
    ],
    [
      "cella vuota in una colonna tutta vuota mentre le righe scorrono",
      [["A", ""], ["uno", ""], ["x", ""], ["c", ""]],
      [["A", ""], ["x", ""], ["c", ""], ["n", ""]],
      { row: 2, column: 1 },
      { row: 1, column: 1 },
    ],
  ];

  it.each(cases)("%s", (_name, from, to, at, expected) => {
    expect(followCell(from, to, at, 1)).toEqual(expected);
  });
});

describe("tasti lasciati al campo aperto (`fieldKey`)", () => {
  const listeners: ((event: KeyboardEvent) => void)[] = [];

  function install(fieldHistory?: (event: KeyboardEvent) => boolean) {
    const reached = vi.fn();
    const onDocument = (event: KeyboardEvent) => reached(event);
    document.addEventListener("keydown", onDocument);
    listeners.push(onDocument);
    const { frame, input } = mount([["A"], ["uno"]], fieldHistory ? { fieldHistory } : {});
    frame.beginEditing({ row: 1, column: 0 });
    return { reached, field: input()! };
  }

  afterEach(() => {
    for (const listener of listeners.splice(0)) document.removeEventListener("keydown", listener);
  });

  it("se `fieldHistory` risponde vero, il tasto viene fermato e non arriva al documento", () => {
    const fieldHistory = vi.fn(() => true);
    const { reached, field } = install(fieldHistory);
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    field.dispatchEvent(event);
    expect(fieldHistory).toHaveBeenCalledTimes(1);
    expect(fieldHistory).toHaveBeenCalledWith(event);
    expect(event.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
  });

  it("se `fieldHistory` risponde falso, il tasto non viene fermato ma non arriva al documento", () => {
    const fieldHistory = vi.fn(() => false);
    const { reached, field } = install(fieldHistory);
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    field.dispatchEvent(event);
    expect(fieldHistory).toHaveBeenCalledTimes(1);
    expect(fieldHistory).toHaveBeenCalledWith(event);
    expect(event.defaultPrevented).toBe(false);
    expect(reached).not.toHaveBeenCalled();
  });

  it("senza `fieldHistory` sull'ospite, il tasto non viene fermato e non arriva al documento", () => {
    const { reached, field } = install();
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    field.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(reached).not.toHaveBeenCalled();
  });
});
