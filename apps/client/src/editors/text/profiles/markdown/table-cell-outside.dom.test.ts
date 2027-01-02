// @vitest-environment happy-dom
// La cella aperta mentre la tabella cambia da un'altra parte (il file sul
// disco, un altro riquadro) o per un comando della tabella: un ridisegno non
// scrive mai nella nota, e ciò che si scrive non si perde.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRAFT_MS } from "../../../../state/document-session";
import * as notices from "../../../../ui/notify";
import { t } from "../../../../i18n/strings";
import { cellInput, ID, openPane, press, setup, typeInto, unmountAll } from "./table-cell-test-support";

const table = (...rows: string[]) => `Paragrafo.\n\n| A | B |\n| --- | --- |\n${rows.join("\n")}\n\nDopo.\n`;
const START = table("| uno | due |", "|  | tre |");

let errors: ReturnType<typeof vi.spyOn>;
let told: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  told = vi.spyOn(notices, "notify");
});

afterEach(() => {
  unmountAll();
  vi.useRealTimers();
  // CodeMirror manda qui l'eccezione di una scrittura dentro un aggiornamento.
  const seen = errors.mock.calls;
  vi.restoreAllMocks();
  expect(seen).toEqual([]);
});

type Pane = Awaited<ReturnType<typeof setup>>;

/// Apre la prima cella dell'ultima riga scrivendoci `text`.
function write(made: Pane, text: string): HTMLInputElement {
  made.grid.focus();
  for (let n = 0; n < 2; n++) press(made.grid, "ArrowDown");
  press(made.grid, text[0]!);
  const input = cellInput(made.parent);
  typeInto(input, text.slice(1));
  return input;
}

/// La nota salvata, poi cambiata sul disco da un altro programma.
async function changeOnDisk(made: Pane, text: string): Promise<void> {
  await vi.advanceTimersByTimeAsync(DRAFT_MS + 50);
  expect(made.sessions.get(ID)!.dirty).toBe(false);
  Object.assign(made.disk, { text, revision: "rev-3" });
  expect(await made.sessions.reloadIfClean(ID)).toMatchObject({ kind: "reloaded" });
}

/// Editor e sessione dicono `text`, e la tabella è disegnata una volta sola.
function same(made: Pick<Pane, "sessions" | "ed" | "parent">, text: string): void {
  expect(made.sessions.text(ID)).toBe(text);
  expect(made.ed.buffer.getDoc()).toBe(text);
  expect(made.parent.querySelectorAll(".tb-grid")).toHaveLength(1);
  expect(made.parent.querySelectorAll(".tb-input").length).toBeLessThanOrEqual(1);
}

const shown = (parent: HTMLElement) => [...parent.querySelectorAll<HTMLElement>(".tb-grid tbody tr")]
  .map((row) => [...row.querySelectorAll<HTMLElement>(".tb-cell")].map((cell) => cell.querySelector("input")?.value ?? cell.textContent));

describe("righe e colonne cambiate da fuori con la cella aperta", () => {
  it("una riga nuova sul disco sopra la cella: il campo resta sulla sua cella e continua a scrivere", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    const input = write(made, "Xyz");
    await changeOnDisk(made, table("| nuova | riga |", "| uno | due |", "| Xyz | tre |"));
    expect(cellInput(made.parent)).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(shown(made.parent)).toEqual([["A", "B"], ["nuova", "riga"], ["uno", "due"], ["Xyz", "tre"]]);
    typeInto(input, "w");
    same(made, table("| nuova | riga |", "| uno | due |", "| Xyzw | tre |"));
    press(input, "Enter");
    same(made, table("| nuova | riga |", "| uno | due |", "| Xyzw | tre |"));
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(shown(made.parent)[3]).toEqual(["Xyzw", "tre"]);
  });

  it("una colonna in un altro riquadro: il campo la segue", async () => {
    const made = await setup(START);
    const other = openPane(made.sessions, "altro");
    const input = write(made, "Xyz");
    const starts = [...other.view.state.doc.toString().matchAll(/^\|/gm)].map((found) => found.index);
    other.view.dispatch({
      changes: ["| N ", "| --- ", "|  ", "|  "].map((insert, n) => ({ from: starts[n]!, insert })),
      userEvent: "input",
    });
    const text = "Paragrafo.\n\n| N | A | B |\n| --- | --- | --- |\n|  | uno | due |\n|  | Xyz | tre |\n\nDopo.\n";
    expect(cellInput(made.parent)).toBe(input);
    typeInto(input, "w");
    const after = text.replace("Xyz", "Xyzw");
    same(made, after);
    same({ ...made, ...other }, after);
  });

  it("una riga aggiunta e una tolta nell'altro riquadro, coi gesti della sua griglia", async () => {
    const made = await setup(START);
    const other = openPane(made.sessions, "altro");
    const input = write(made, "Xyz");
    other.parent.querySelector<HTMLButtonElement>('[data-add="row"]')!.click();
    input.focus();
    typeInto(input, "w");
    expect(shown(made.parent)).toEqual([["A", "B"], ["uno", "due"], ["Xyzw", "tre"], ["", ""]]);
    expect(shown(other.parent)).toEqual(shown(made.parent));
    expect(made.ed.buffer.getDoc()).toBe(made.sessions.text(ID));
    expect(other.ed.buffer.getDoc()).toBe(made.sessions.text(ID));
  });

  it("un paragrafo sopra la tabella: il campo non si accorge di niente", async () => {
    const made = await setup(START);
    const other = openPane(made.sessions, "altro");
    const input = write(made, "Xyz");
    other.view.dispatch({ changes: { from: 0, insert: "Prima.\n\n" }, userEvent: "input" });
    expect(cellInput(made.parent)).toBe(input);
    expect(document.activeElement).toBe(input);
    typeInto(input, "w");
    same(made, "Prima.\n\n" + table("| uno | due |", "| Xyzw | tre |"));
  });

  it("la nota riscritta tutta in un altro riquadro: la cella si chiude, senza scrivere", async () => {
    const made = await setup(START);
    const other = openPane(made.sessions, "altro");
    write(made, "Xyz");
    const text = table("| nuova | riga |", "| uno | due |", "| Xyz | tre |");
    other.view.dispatch({ changes: { from: 0, to: other.view.state.doc.length, insert: text }, userEvent: "input" });
    await Promise.resolve();
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, text);
    same({ ...made, ...other }, text);
  });

  it("la riga della cella tolta sul disco: la cella si chiude e la nota resta quella del disco", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    write(made, "Xyz");
    await changeOnDisk(made, table("| uno | due |"));
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, table("| uno | due |"));
    // La tastiera resta alla griglia, non a un campo morto.
    expect(document.activeElement).toBe(made.grid);
  });

  it("una composizione in corso sopravvive alla riga nuova", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    const input = write(made, "Xy");
    await vi.advanceTimersByTimeAsync(DRAFT_MS + 50);
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "Xyに";
    input.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", isComposing: true, bubbles: true }));
    await changeOnDisk(made, table("| nuova | riga |", "| uno | due |", "| Xy | tre |"));
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Xyに");
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    same(made, table("| nuova | riga |", "| uno | due |", "| Xyに | tre |"));
  });

  it("una composizione la cui cella sparisce: l'avviso ne tiene il testo", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    const input = write(made, "Xy");
    await vi.advanceTimersByTimeAsync(DRAFT_MS + 50);
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "Xyに";
    await changeOnDisk(made, table("| uno | due |"));
    expect(told).toHaveBeenCalledWith(t("table.cell.gone", { text: "Xyに" }), "info");
    same(made, table("| uno | due |"));
  });

  it("una riga tolta altrove mentre la cella resta al suo posto: gli altri intervalli si svuotano", async () => {
    const start = table("| r1 | c1 |", "| r2 | c2 |", "| r3 | c3 |", "| r4 | c4 |");
    const after = table("| r1 | c1 |", "| r2 | c2 |", "| r4 | c4 |");
    const made = await setup(start);
    vi.useFakeTimers();
    const r3 = made.grid.querySelector<HTMLElement>('.tb-cell[data-row="3"][data-col="0"]')!;
    const r1 = made.grid.querySelector<HTMLElement>('.tb-cell[data-row="1"][data-col="0"]')!;
    const c1 = made.grid.querySelector<HTMLElement>('.tb-cell[data-row="1"][data-col="1"]')!;
    r3.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    r1.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    c1.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, shiftKey: true }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    press(made.grid, "F2");
    const input = cellInput(made.parent);
    expect(input.value).toBe("r1");
    const boxes = [...made.grid.querySelectorAll<HTMLElement>(".tb-sel")];
    expect(boxes).toHaveLength(2);
    expect(boxes.every((box) => !box.hidden)).toBe(true);
    await changeOnDisk(made, after);
    expect(cellInput(made.parent)).toBe(input);
    press(input, "Escape");
    press(made.grid, "Delete");
    same(made, table("| | c1 |", "| r2 | c2 |", "| r4 | c4 |"));
  });
});

describe("la cella aperta cambiata da fuori", () => {
  it("il campo prende il testo di fuori, e la battuta dopo ci scrive sopra", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    const input = write(made, "Xyz");
    await changeOnDisk(made, table("| uno | due |", "| Altro | tre |"));
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Altro");
    typeInto(input, "!");
    same(made, table("| uno | due |", "| Altro! | tre |"));
    // Esc torna al testo di fuori, non a quello di prima.
    press(input, "Escape");
    same(made, table("| uno | due |", "| Altro | tre |"));
  });

  it("Esc senza altre battute lascia il testo di fuori", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    const input = write(made, "Xyz");
    await changeOnDisk(made, table("| uno | due |", "| Altro | tre |"));
    press(input, "Escape");
    same(made, table("| uno | due |", "| Altro | tre |"));
  });

  it("un cambio in un'altra cella non tocca il campo, e Esc rimette la cella di prima", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    const input = write(made, "Xyz ");
    await changeOnDisk(made, table("| UNO | due |", "| Xyz | tre |"));
    expect(input.value).toBe("Xyz ");
    press(input, "Escape");
    expect(shown(made.parent)).toEqual([["A", "B"], ["UNO", "due"], ["", "tre"]]);
  });

  it("con una composizione in corso resta ciò che si scrive, lo si dice, e Esc rimette il testo di fuori", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    const input = write(made, "Xy");
    await vi.advanceTimersByTimeAsync(DRAFT_MS + 50);
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "Xyに";
    await changeOnDisk(made, table("| uno | due |", "| Altro | tre |"));
    expect(input.value).toBe("Xyに");
    expect(told).toHaveBeenCalledWith(t("table.cell.outside", { text: "Altro" }), "info");
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    same(made, table("| uno | due |", "| Xyに | tre |"));
    press(input, "Escape");
    same(made, table("| uno | due |", "| Altro | tre |"));
  });

  it("composizione annullata con cambio da fuori: la nota resta quella di fuori e il campo la prende", async () => {
    const made = await setup(table("| old | due |", "|  | tre |"));
    const other = openPane(made.sessions, "altro");
    made.grid.focus();
    press(made.grid, "ArrowDown");
    press(made.grid, "F2");
    const input = cellInput(made.parent);
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "olda";
    input.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", isComposing: true, bubbles: true }));
    const at = other.view.state.doc.toString().indexOf("old");
    other.view.dispatch({ changes: { from: at, to: at + 3, insert: "remote" }, userEvent: "input" });
    expect(input.value).toBe("olda");
    expect(told).toHaveBeenCalledWith(t("table.cell.outside", { text: "remote" }), "info");
    input.value = "old";
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    expect(input.value).toBe("remote");
    const remote = table("| remote | due |", "|  | tre |");
    same(made, remote);
    same({ ...made, ...other }, remote);
  });

  it("composizione conclusa con cambio da fuori: vince il testo composto", async () => {
    const made = await setup(table("| old | due |", "|  | tre |"));
    const other = openPane(made.sessions, "altro");
    made.grid.focus();
    press(made.grid, "ArrowDown");
    press(made.grid, "F2");
    const input = cellInput(made.parent);
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "olda";
    input.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", isComposing: true, bubbles: true }));
    const at = other.view.state.doc.toString().indexOf("old");
    other.view.dispatch({ changes: { from: at, to: at + 3, insert: "remote" }, userEvent: "input" });
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    const composed = table("| olda | due |", "|  | tre |");
    same(made, composed);
    same({ ...made, ...other }, composed);
  });

  it("composizione annullata senza cambio da fuori dopo uno spazio in coda: campo e cursore intatti, nessuna transazione", async () => {
    const made = await setup(table("| altro | due |", "|  | tre |"));
    const input = write(made, "uno ");
    input.setSelectionRange(2, 2);
    const dispatched = vi.spyOn(made.view, "dispatch");
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "uno a";
    input.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", isComposing: true, bubbles: true }));
    input.value = "uno ";
    input.setSelectionRange(2, 2);
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    expect(input.value).toBe("uno ");
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 2]);
    expect(dispatched).not.toHaveBeenCalled();
    expect(told).not.toHaveBeenCalled();
  });

  it("Ctrl+B nel campo aperto conta come scritto quando la riga sparisce da fuori", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    made.grid.focus();
    press(made.grid, "ArrowDown");
    press(made.grid, "F2");
    const input = cellInput(made.parent);
    input.setSelectionRange(0, input.value.length);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(input.value).toBe("**uno**");
    await changeOnDisk(made, table("|  | tre |"));
    expect(told).toHaveBeenCalledWith(t("table.cell.gone", { text: "**uno**" }), "info");
  });

  it("Ctrl+B nel campo aperto conta come scritto quando la cella cambia altrove", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    made.grid.focus();
    press(made.grid, "ArrowDown");
    press(made.grid, "F2");
    const input = cellInput(made.parent);
    input.setSelectionRange(0, input.value.length);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(input.value).toBe("**uno**");
    await changeOnDisk(made, table("| altro | due |", "|  | tre |"));
    expect(input.value).toBe("altro");
    expect(told).toHaveBeenCalledWith(t("table.cell.replaced", { text: "**uno**" }), "info");
  });
});

describe("la cella aperta cambiata da fuori, i casi al margine", () => {
  it("una composizione appena cominciata non perde il suo campo", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    const input = write(made, "Xy");
    await vi.advanceTimersByTimeAsync(DRAFT_MS + 50);
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    await changeOnDisk(made, table("| uno | due |", "| Altro | tre |"));
    // Riscrivere il campo adesso romperebbe la composizione.
    expect(input.value).toBe("Xy");
    expect(told).toHaveBeenCalledWith(t("table.cell.outside", { text: "Altro" }), "info");
  });

  it("Invio dopo il testo di fuori non scrive niente, e l'annulla tiene uguali editor e sessione", async () => {
    const made = await setup(START);
    vi.useFakeTimers();
    const input = write(made, "Xyz");
    const outside = table("| uno | due |", "| Altro | tre |");
    await changeOnDisk(made, outside);
    press(input, "Enter");
    same(made, outside);
    expect(made.sessions.get(ID)!.dirty).toBe(false);
    while (made.ed.undo()) same(made, made.sessions.text(ID)!);
    same(made, made.sessions.text(ID)!);
  });
});

describe("i comandi della tabella con la cella aperta", () => {
  const cells = (made: Pane) => shown(made.parent);

  for (const [id, expected] of [
    ["markdown.table.row.after", [["A", "B"], ["uno", "due"], ["Xyz", "tre"], ["", ""]]],
    ["markdown.table.column.before", [["", "A", "B"], ["", "uno", "due"], ["", "Xyz", "tre"]]],
    ["markdown.table.row.up", [["A", "B"], ["Xyz", "tre"], ["uno", "due"]]],
    ["markdown.table.row.delete", [["A", "B"], ["uno", "due"]]],
  ] as const) {
    it(`${id} dalla barra: prima la cella, poi il comando, in due passi d'annulla`, async () => {
      const made = await setup(START);
      write(made, "Xyz");
      const confirmed = made.sessions.text(ID)!;
      expect(made.ed.editorActions.run(id)).toBe(true);
      expect(made.parent.querySelector(".tb-input")).toBeNull();
      expect(cells(made)).toEqual(expected);
      same(made, made.sessions.text(ID)!);
      expect(made.ed.undo()).toBe(true);
      same(made, confirmed);
      expect(made.ed.undo()).toBe(true);
      same(made, START);
      expect(made.ed.undo()).toBe(false);
    });
  }

  it("il grassetto vale sul testo confermato e riapre la cella col cursore in fondo", async () => {
    const made = await setup(START);
    write(made, "Xyz");
    expect(made.ed.editorActions.run("markdown.bold")).toBe(true);
    const input = cellInput(made.parent);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("**Xyz**");
    expect([input.selectionStart, input.selectionEnd]).toEqual([7, 7]);
    same(made, table("| uno | due |", "| **Xyz** | tre |"));
    press(document.activeElement as HTMLElement, "ArrowRight");
    expect(cellInput(made.parent)).toBe(input);
    same(made, table("| uno | due |", "| **Xyz** | tre |"));
    expect(made.ed.undo()).toBe(true);
    same(made, table("| uno | due |", "| Xyz | tre |"));
    expect(made.ed.undo()).toBe(true);
    same(made, START);
  });

  it("dopo il grassetto si continua a scrivere nella cella riaperta, in tre passi d'annulla", async () => {
    const made = await setup(START);
    write(made, "Xyz");
    expect(made.ed.editorActions.run("markdown.bold")).toBe(true);
    const input = cellInput(made.parent);
    expect(document.activeElement).toBe(input);
    typeInto(input, " ab");
    press(input, "Enter");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, table("| uno | due |", "| **Xyz** ab | tre |"));
    expect(made.ed.undo()).toBe(true);
    same(made, table("| uno | due |", "| **Xyz** | tre |"));
    expect(made.ed.undo()).toBe(true);
    same(made, table("| uno | due |", "| Xyz | tre |"));
    expect(made.ed.undo()).toBe(true);
    same(made, START);
    expect(made.ed.undo()).toBe(false);
  });

  it("con una proposta non accettata il grassetto dalla barra tiene solo ciò che si è scritto", async () => {
    const made = await setup(START);
    const input = write(made, "u");
    expect(input.value).toBe("uno");
    expect(input.classList.contains("is-proposal")).toBe(true);
    expect(made.ed.editorActions.run("markdown.bold")).toBe(true);
    same(made, table("| uno | due |", "| **u** | tre |"));
    const reopened = cellInput(made.parent);
    expect(reopened.value).toBe("**u**");
    expect(document.activeElement).toBe(reopened);
  });

  it("con una proposta non accettata Mod+B nel campo la scarta prima di formattare", async () => {
    const made = await setup(START);
    const input = write(made, "u");
    expect(input.value).toBe("uno");
    expect(input.classList.contains("is-proposal")).toBe(true);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(input.classList.contains("is-proposal")).toBe(false);
    expect(input.value).toBe("u****");
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 3]);
    same(made, table("| uno | due |", "| u**** | tre |"));
  });

  it("accettata la proposta con la freccia a destra il grassetto vale sul valore intero", async () => {
    const made = await setup(START);
    made.grid.focus();
    for (let n = 0; n < 2; n++) press(made.grid, "ArrowDown");
    press(made.grid, "F2");
    const input = cellInput(made.parent);
    typeInto(input, "u");
    expect(input.value).toBe("uno");
    expect(input.classList.contains("is-proposal")).toBe(true);
    press(input, "ArrowRight");
    expect(input.classList.contains("is-proposal")).toBe(false);
    expect(cellInput(made.parent)).toBe(input);
    expect(made.ed.editorActions.run("markdown.bold")).toBe(true);
    same(made, table("| uno | due |", "| **uno** | tre |"));
    const reopened = cellInput(made.parent);
    expect(reopened.value).toBe("**uno**");
    expect(document.activeElement).toBe(reopened);
  });

  it("un comando che adesso non vale lascia la cella aperta e la nota com'erano", async () => {
    const made = await setup(START);
    // Nell'intestazione «Elimina riga» non vale; sull'ultima riga non vale «Sposta riga in giù».
    made.grid.focus();
    press(made.grid, "F2");
    const headInput = cellInput(made.parent);
    typeInto(headInput, "1");
    const headNote = made.sessions.text(ID)!;
    expect(made.ed.editorActions.state("markdown.table.row.delete").enabled).toBe(false);
    expect(made.ed.editorActions.run("markdown.table.row.delete")).toBe(false);
    expect(cellInput(made.parent)).toBe(headInput);
    expect(headInput.value).toBe("A1");
    expect(document.activeElement).toBe(headInput);
    same(made, headNote);
    press(headInput, "Escape");

    const input = write(made, "Xyz");
    const note = made.sessions.text(ID)!;
    expect(made.ed.editorActions.state("markdown.table.row.down").enabled).toBe(false);
    expect(made.ed.editorActions.run("markdown.table.row.down")).toBe(false);
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Xyz");
    expect(document.activeElement).toBe(input);
    same(made, note);
  });

  it("togliere la formattazione riapre la cella; ordinare quando sposta la riga la lascia chiusa", async () => {
    const made = await setup(START);
    write(made, "**Xyz**");
    expect(made.ed.editorActions.run("markdown.clear")).toBe(true);
    const input = cellInput(made.parent);
    expect(input.value).toBe("Xyz");
    expect(document.activeElement).toBe(input);
    same(made, table("| uno | due |", "| Xyz | tre |"));
    expect(made.ed.editorActions.run("markdown.table.sort.descending")).toBe(true);
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, table("| Xyz | tre |", "| uno | due |"));
  });

  it("Esc dopo il grassetto lascia il testo formattato senza passi in più", async () => {
    const made = await setup(START);
    write(made, "Xyz");
    expect(made.ed.editorActions.run("markdown.bold")).toBe(true);
    const input = cellInput(made.parent);
    expect(document.activeElement).toBe(input);
    press(input, "Escape");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, table("| uno | due |", "| **Xyz** | tre |"));
    expect(made.ed.undo()).toBe(true);
    same(made, table("| uno | due |", "| Xyz | tre |"));
    expect(made.ed.undo()).toBe(true);
    same(made, START);
    expect(made.ed.undo()).toBe(false);
  });

  it("un comando durante una composizione vale sul testo che si vede nella cella", async () => {
    const made = await setup(START);
    const input = write(made, "Xy");
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "Xyに";
    expect(made.ed.editorActions.run("markdown.bold")).toBe(true);
    same(made, table("| uno | due |", "| **Xyに** | tre |"));
  });

  it("il «+» della griglia conferma la cella e aggiunge la riga", async () => {
    const made = await setup(START);
    write(made, "Xyz");
    made.parent.querySelector<HTMLButtonElement>('[data-add="row"]')!.click();
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(cells(made)).toEqual([["A", "B"], ["uno", "due"], ["Xyz", "tre"], ["", ""]]);
    same(made, made.sessions.text(ID)!);
  });

  it("il menu su un'altra cella conferma quella aperta", async () => {
    const made = await setup(START);
    write(made, "Xyz");
    const cell = made.parent.querySelector<HTMLElement>('.tb-grid [data-row="1"][data-col="0"]')!;
    for (const type of ["mousedown", "contextmenu"]) {
      cell.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 2, clientX: 10, clientY: 10 }));
    }
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, table("| uno | due |", "| Xyz | tre |"));
    press(document.querySelector<HTMLElement>("[role=menu]") ?? document.body, "Escape");
  });
});

describe("la cella aperta sparisce", () => {
  const THREE = table("| uno | due |", "| x | tre |", "| quattro | d |");
  const GONE = table("| uno | due |", "| quattro | d |");

  async function gone() {
    const made = await setup(THREE);
    vi.useFakeTimers();
    write(made, "Xyz");
    await changeOnDisk(made, GONE);
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(document.activeElement).toBe(made.grid);
    return made;
  }

  it("continuare a scrivere non apre nessuna cella, la nota resta quella del disco e l'avviso ha il testo", async () => {
    const made = await gone();
    press(document.activeElement as HTMLElement, "w");
    press(document.activeElement as HTMLElement, "v");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, GONE);
    expect(told).toHaveBeenCalledWith(t("table.cell.gone", { text: "Xyz" }), "info");
  });

  it("Canc non svuota la riga salita al posto di quella sparita", async () => {
    const made = await gone();
    press(document.activeElement as HTMLElement, "Delete");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, GONE);
    expect(told).toHaveBeenCalledWith(t("table.cell.gone", { text: "Xyz" }), "info");
  });

  it("Invio seguito da una lettera non apre né riscrive la cella", async () => {
    const made = await gone();
    press(document.activeElement as HTMLElement, "Enter");
    press(document.activeElement as HTMLElement, "w");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, GONE);
    expect(told).toHaveBeenCalledWith(t("table.cell.gone", { text: "Xyz" }), "info");
  });

  it("taglia e incolla non toccano gli appunti né la cella", async () => {
    const made = await gone();
    const store = { plain: "", html: "" };
    const cut = new Event("cut", { bubbles: true, cancelable: true });
    Object.defineProperty(cut, "clipboardData", {
      value: {
        setData: (type: string, value: string) => {
          if (type === "text/plain") store.plain = value;
          if (type === "text/html") store.html = value;
        },
      },
    });
    (document.activeElement as HTMLElement).dispatchEvent(cut);
    expect(cut.defaultPrevented).toBe(true);
    expect(store).toEqual({ plain: "", html: "" });
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: { getData: (type: string) => (type === "text/plain" ? "ZZ" : "") },
    });
    (document.activeElement as HTMLElement).dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, GONE);
    expect(told).toHaveBeenCalledWith(t("table.cell.gone", { text: "Xyz" }), "info");
  });

  it("il grassetto dalla barra non vale e non cambia la nota", async () => {
    const made = await gone();
    expect(made.ed.editorActions.state("markdown.bold")).toEqual({ enabled: false, active: null });
    expect(made.ed.editorActions.run("markdown.bold")).toBe(false);
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, GONE);
    expect(told).toHaveBeenCalledWith(t("table.cell.gone", { text: "Xyz" }), "info");
  });

  it("una freccia riporta la selezione, e scrivere apre il campo nella cella scelta", async () => {
    const made = await gone();
    expect(made.grid.querySelector<HTMLElement>(".tb-sel")!.hidden).toBe(true);
    expect(made.grid.querySelector<HTMLElement>(".tb-act")!.hidden).toBe(true);
    expect(made.grid.querySelector<HTMLElement>(".tb-fill")!.hidden).toBe(true);
    for (const handle of made.grid.querySelectorAll<HTMLElement>(".tb-handle")) expect(handle.hidden).toBe(true);
    press(document.activeElement as HTMLElement, "ArrowUp");
    expect(made.grid.querySelector<HTMLElement>(".tb-sel")!.hidden).toBe(false);
    expect(made.grid.querySelector<HTMLElement>(".tb-act")!.hidden).toBe(false);
    expect(made.grid.querySelector<HTMLElement>(".tb-fill")!.hidden).toBe(false);
    for (const handle of made.grid.querySelectorAll<HTMLElement>(".tb-handle")) expect(handle.hidden).toBe(false);
    press(document.activeElement as HTMLElement, "w");
    const input = cellInput(made.parent);
    expect(input.value).toBe("w");
    expect(input.parentElement!.dataset.row).toBe("1");
    expect(input.parentElement!.dataset.col).toBe("0");
    same(made, table("| w | due |", "| quattro | d |"));
  });

  it("dopo un clic su una cella scrivere torna a funzionare", async () => {
    const made = await gone();
    expect(made.grid.querySelector<HTMLElement>(".tb-sel")!.hidden).toBe(true);
    const cell = made.grid.querySelector<HTMLElement>('[data-row="2"][data-col="0"]')!;
    cell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(made.grid.querySelector<HTMLElement>(".tb-sel")!.hidden).toBe(false);
    press(document.activeElement as HTMLElement, "w");
    const input = cellInput(made.parent);
    expect(input.value).toBe("w");
    same(made, table("| uno | due |", "| w | d |"));
  });

  it("cella aperta con F2 senza scrivere nulla: nessun avviso, e scrivere resta fermo finché non si sceglie una cella", async () => {
    const made = await setup(THREE);
    vi.useFakeTimers();
    made.grid.focus();
    for (let n = 0; n < 2; n++) press(made.grid, "ArrowDown");
    press(made.grid, "F2");
    expect(cellInput(made.parent).value).toBe("x");
    await changeOnDisk(made, GONE);
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(document.activeElement).toBe(made.grid);
    expect(told).not.toHaveBeenCalled();
    press(document.activeElement as HTMLElement, "w");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, GONE);
    press(document.activeElement as HTMLElement, "ArrowUp");
    press(document.activeElement as HTMLElement, "w");
    expect(cellInput(made.parent).value).toBe("w");
    same(made, table("| w | due |", "| quattro | d |"));
  });

  it("riquadro chiuso con la cella aperta e il suo testo già nella nota: nessun avviso", async () => {
    const made = await setup(THREE);
    const other = openPane(made.sessions, "altro");
    write({ ...made, ...other }, "Xyz");
    other.ed.destroy();
    other.parent.remove();
    expect(told).not.toHaveBeenCalled();
    same(made, table("| uno | due |", "| Xyz | tre |", "| quattro | d |"));
  });

  it("F2 non apre la cella di ripiego", async () => {
    const made = await gone();
    press(document.activeElement as HTMLElement, "F2");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, GONE);
  });

  it("Maiusc+F8, poi una freccia e Canc non svuota la cella di ripiego", async () => {
    const made = await gone();
    const grid = document.activeElement as HTMLElement;
    grid.dispatchEvent(new KeyboardEvent("keydown", { key: "F8", shiftKey: true, bubbles: true, cancelable: true }));
    press(grid, "ArrowUp");
    press(grid, "Delete");
    expect(shown(made.parent)).toEqual([["A", "B"], ["", "due"], ["quattro", "d"]]);
    same(made, table("| | due |", "| quattro | d |"));
  });

  it("tasto destro sul numero della riga 2 sceglie la riga 2", async () => {
    const made = await gone();
    const rowHead = made.grid.querySelector<HTMLElement>('.tb-rowhead[data-row="1"]')!;
    expect(rowHead.textContent).toBe("2");
    for (const type of ["mousedown", "contextmenu"]) {
      rowHead.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 2, clientX: 10, clientY: 10 }));
    }
    const selected = [...made.grid.querySelectorAll<HTMLElement>(".tb-cell.is-selected")]
      .map((cell) => [Number(cell.dataset.row), Number(cell.dataset.col)]);
    expect(selected).toEqual([[1, 0], [1, 1]]);
    expect(made.grid.querySelector<HTMLElement>(".tb-sel")!.hidden).toBe(false);
    press(document.querySelector<HTMLElement>("[role=menu]") ?? document.body, "Escape");
  });

  it("dopo la sparizione della cella, Ctrl+clic su un'altra cella non aggiunge quella di ripiego", async () => {
    const start = table("| r1 | c1 |", "| r2 | c2 |", "| r3 | c3 |");
    const after = table("| r1 | c1 |", "| r3 | c3 |");
    const made = await setup(start);
    vi.useFakeTimers();
    write(made, "x");
    await changeOnDisk(made, after);
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    const r1 = made.grid.querySelector<HTMLElement>('.tb-cell[data-row="1"][data-col="0"]')!;
    r1.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    press(made.grid, "Delete");
    same(made, table("| | c1 |", "| r3 | c3 |"));
  });

  it("dopo la sparizione della cella, Maiusc+clic su un'altra cella non allarga dalla cella di ripiego", async () => {
    const start = table("| r1 | c1 |", "| r2 | c2 |", "| r3 | c3 |");
    const after = table("| r1 | c1 |", "| r3 | c3 |");
    const made = await setup(start);
    vi.useFakeTimers();
    write(made, "x");
    await changeOnDisk(made, after);
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    const r1 = made.grid.querySelector<HTMLElement>('.tb-cell[data-row="1"][data-col="0"]')!;
    r1.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, shiftKey: true }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    press(made.grid, "Delete");
    same(made, table("| | c1 |", "| r3 | c3 |"));
  });

  it("selezione di più celle, cella aperta che sparisce: il tasto destro sul posto lasciato prende solo quella cella", async () => {
    const start = table("| r1 | c1 |", "| r2 | c2 |", "| r3 | c3 |");
    const after = table("| r2 | c2 |", "| r3 | c3 |");
    const made = await setup(start);
    vi.useFakeTimers();
    const r1 = made.grid.querySelector<HTMLElement>('.tb-cell[data-row="1"][data-col="0"]')!;
    const c2 = made.grid.querySelector<HTMLElement>('.tb-cell[data-row="2"][data-col="1"]')!;
    r1.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    c2.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, shiftKey: true }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    press(made.grid, "F2");
    expect(cellInput(made.parent).value).toBe("r1");
    await changeOnDisk(made, after);
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    const now = made.grid.querySelector<HTMLElement>('.tb-cell[data-row="1"][data-col="0"]')!;
    expect(now.textContent).toBe("r2");
    for (const type of ["mousedown", "contextmenu"]) {
      now.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 2, clientX: 10, clientY: 10 }));
    }
    press(document.querySelector<HTMLElement>("[role=menu]") ?? document.body, "Escape");
    press(made.grid, "Delete");
    same(made, table("| | c2 |", "| r3 | c3 |"));
  });
});

describe("annulla con la cella aperta", () => {
  const START_X = table("| uno | due |", "| x | tre |");

  it("cella aperta, testo scritto e annullato fino al testo di partenza: il campo segue senza avvisi, Esc lascia il testo di partenza", async () => {
    const made = await setup(START_X);
    const input = write(made, "Xyz");
    const steps = [
      ["Xy", table("| uno | due |", "| Xy | tre |")],
      ["X", table("| uno | due |", "| X | tre |")],
      ["x", START_X],
    ] as const;
    for (const [value, note] of steps) {
      expect(made.ed.undo()).toBe(true);
      expect(cellInput(made.parent)).toBe(input);
      expect(input.value).toBe(value);
      expect([input.selectionStart, input.selectionEnd]).toEqual([value.length, value.length]);
      expect(told).not.toHaveBeenCalled();
      same(made, note);
    }
    expect(made.ed.undo()).toBe(false);
    press(input, "Escape");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(told).not.toHaveBeenCalled();
    same(made, START_X);
  });

  it("annullato solo a metà: Esc rimette il testo dell'apertura", async () => {
    const made = await setup(START_X);
    const input = write(made, "Xyz");
    expect(made.ed.undo()).toBe(true);
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Xy");
    expect(told).not.toHaveBeenCalled();
    same(made, table("| uno | due |", "| Xy | tre |"));
    press(input, "Escape");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(told).not.toHaveBeenCalled();
    same(made, START_X);
  });

  it("grassetto sulla cella aperta poi annulla: il campo mostra il testo senza grassetto, e Esc lo lascia così", async () => {
    const made = await setup(START);
    write(made, "Xyz");
    expect(made.ed.editorActions.run("markdown.bold")).toBe(true);
    const input = cellInput(made.parent);
    expect(input.value).toBe("**Xyz**");
    expect(made.ed.undo()).toBe(true);
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Xyz");
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 3]);
    expect(told).not.toHaveBeenCalled();
    same(made, table("| uno | due |", "| Xyz | tre |"));
    press(input, "Escape");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(told).not.toHaveBeenCalled();
    same(made, table("| uno | due |", "| Xyz | tre |"));
  });

  it("annulla e poi ripeti con la cella aperta: il campo segue senza avvisi", async () => {
    const made = await setup(START_X);
    const input = write(made, "Xyz");
    expect(made.ed.undo()).toBe(true);
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Xy");
    same(made, table("| uno | due |", "| Xy | tre |"));
    expect(made.ed.redo()).toBe(true);
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Xyz");
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 3]);
    expect(told).not.toHaveBeenCalled();
    same(made, table("| uno | due |", "| Xyz | tre |"));
    press(input, "Escape");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, START_X);
  });

  it("lo stesso cambio arrivato da un altro riquadro resta un cambio da fuori", async () => {
    const made = await setup(START_X);
    const other = openPane(made.sessions, "altro");
    const input = write(made, "Xyz");
    const at = other.view.state.doc.toString().indexOf("Xyz");
    other.view.dispatch({ changes: { from: at, to: at + 3, insert: "Xy" }, userEvent: "input" });
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Xy");
    expect(told).toHaveBeenCalledWith(t("table.cell.replaced", { text: "Xyz" }), "info");
    const changed = table("| uno | due |", "| Xy | tre |");
    same(made, changed);
    same({ ...made, ...other }, changed);
    press(input, "Escape");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, changed);
    same({ ...made, ...other }, changed);
  });

  it("un altro riquadro annulla il proprio cambio sulla cella aperta qui: qui è un cambio da fuori", async () => {
    const made = await setup(START_X);
    const other = openPane(made.sessions, "altro");
    const at = other.view.state.doc.toString().indexOf("| x |") + 2;
    other.view.dispatch({ changes: { from: at, to: at + 1, insert: "Altro" }, userEvent: "input" });
    made.grid.focus();
    for (let n = 0; n < 2; n++) press(made.grid, "ArrowDown");
    press(made.grid, "F2");
    const input = cellInput(made.parent);
    expect(input.value).toBe("Altro");
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "Altroに";
    input.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", isComposing: true, bubbles: true }));
    expect(other.ed.undo()).toBe(true);
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Altroに");
    expect(told).toHaveBeenCalledWith(t("table.cell.outside", { text: "x" }), "info");
    same(made, START_X);
    same({ ...made, ...other }, START_X);
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    const composed = table("| uno | due |", "| Altroに | tre |");
    same(made, composed);
    same({ ...made, ...other }, composed);
    press(input, "Escape");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, START_X);
    same({ ...made, ...other }, START_X);
  });

  it("annulla proprio durante una composizione: il campo resta com'è senza avvisi e Esc torna all'apertura", async () => {
    const made = await setup(START_X);
    const input = write(made, "Xy");
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "Xyに";
    input.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", isComposing: true, bubbles: true }));
    expect(made.ed.undo()).toBe(true);
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Xyに");
    expect(told).not.toHaveBeenCalled();
    same(made, table("| uno | due |", "| X | tre |"));
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    same(made, table("| uno | due |", "| Xyに | tre |"));
    press(input, "Escape");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, START_X);
  });
});

describe("due riquadri, incolla nel campo e sola lettura", () => {
  it("due riquadri con celle aperte in righe diverse: ognuno tiene il proprio testo, senza avvisi", async () => {
    const made = await setup(START);
    const other = openPane(made.sessions, "altro");
    // Primo riquadro: ultima riga, prima cella (vuota).
    const first = write(made, "a");
    // Secondo riquadro: prima riga del corpo, prima cella («uno»).
    other.grid.focus();
    press(other.grid, "ArrowDown");
    press(other.grid, "p");
    const second = cellInput(other.parent);

    typeInto(first, "b");
    typeInto(second, "q");
    typeInto(first, "c");
    typeInto(second, "r");

    const expected = table("| pqr | due |", "| abc | tre |");
    expect(cellInput(made.parent)).toBe(first);
    expect(cellInput(other.parent)).toBe(second);
    expect(first.value).toBe("abc");
    expect(second.value).toBe("pqr");
    expect(told).not.toHaveBeenCalled();
    same(made, expected);
    same({ ...made, ...other }, expected);

    press(first, "Enter");
    press(second, "Enter");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(other.parent.querySelector(".tb-input")).toBeNull();
    expect(told).not.toHaveBeenCalled();
    same(made, expected);
    same({ ...made, ...other }, expected);
  });

  it("due riquadri con la stessa cella aperta: restano allineati a ogni passo, vince l'ultima conferma e nessuna altra cella cambia", async () => {
    const made = await setup(START);
    const other = openPane(made.sessions, "altro");
    made.grid.focus();
    for (let n = 0; n < 2; n++) press(made.grid, "ArrowDown");
    press(made.grid, "F2");
    const first = cellInput(made.parent);

    other.grid.focus();
    for (let n = 0; n < 2; n++) press(other.grid, "ArrowDown");
    press(other.grid, "F2");
    const second = cellInput(other.parent);

    const check = (value: string) => {
      const note = table("| uno | due |", `| ${value} | tre |`);
      same(made, note);
      same({ ...made, ...other }, note);
    };

    typeInto(first, "a");
    check("a");
    typeInto(first, "b");
    check("ab");

    typeInto(second, "c");
    check("abc");
    typeInto(second, "d");
    check("abcd");

    press(first, "Enter");
    check("abcd");
    press(second, "Enter");
    check("abcd");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(other.parent.querySelector(".tb-input")).toBeNull();
    expect(shown(made.parent)).toEqual([["A", "B"], ["uno", "due"], ["abcd", "tre"]]);
    expect(shown(other.parent)).toEqual([["A", "B"], ["uno", "due"], ["abcd", "tre"]]);
  });

  it("due riquadri con celle aperte in righe diverse e uno elimina la riga dell'altro: l'altro chiude con l'avviso e non scrive più", async () => {
    const three = table("| uno | due |", "| x | tre |", "| quattro | d |");
    const made = await setup(three);
    const other = openPane(made.sessions, "altro");
    // Primo riquadro sulla seconda riga del corpo («x»).
    write(made, "Xyz");
    // Secondo riquadro aperto su una riga diversa (la prima del corpo).
    other.grid.focus();
    press(other.grid, "ArrowDown");
    press(other.grid, "p");
    expect(made.parent.querySelector(".tb-input")).not.toBeNull();
    expect(other.parent.querySelector(".tb-input")).not.toBeNull();

    // Il secondo riquadro elimina la riga in cui il primo sta scrivendo.
    const cell = other.parent.querySelector<HTMLElement>('.tb-grid [data-row="2"][data-col="0"]')!;
    cell.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 10, clientY: 10 }));
    const remove = [...document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")]
      .find((button) => button.textContent?.startsWith(t("table.menu.delete_row")));
    expect(remove).toBeDefined();
    remove!.click();

    // Eliminare una riga riscrive la tabella allineata.
    const after = [
      "Paragrafo.",
      "",
      "| A       | B   |",
      "| ------- | --- |",
      "| p       | due |",
      "| quattro | d   |",
      "",
      "Dopo.",
      "",
    ].join("\n");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(told).toHaveBeenCalledWith(t("table.cell.gone", { text: "Xyz" }), "info");
    expect(shown(other.parent)).toEqual([["A", "B"], ["p", "due"], ["quattro", "d"]]);
    same(made, after);
    same({ ...made, ...other }, after);

    // Le battute che arrivano dopo nel primo riquadro non scrivono niente.
    made.grid.focus();
    press(made.grid, "w");
    press(made.grid, "v");
    expect(made.parent.querySelector(".tb-input")).toBeNull();
    same(made, after);
    same({ ...made, ...other }, after);
  });

  it("incolla dentro il campo aperto: la cornice non lo intercetta e la tabella resta com'era", async () => {
    const made = await setup(START);
    const input = write(made, "Xyz");
    const before = table("| uno | due |", "| Xyz | tre |");
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: { getData: (type: string) => (type === "text/plain" ? "alfa\tbeta\ngamma\tdelta" : "") },
    });
    input.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(false);
    expect(cellInput(made.parent)).toBe(input);
    expect(input.value).toBe("Xyz");
    expect(shown(made.parent)).toEqual([["A", "B"], ["uno", "due"], ["Xyz", "tre"]]);
    same(made, before);
  });

  for (const key of ["Escape", "Enter"] as const) {
    it(`la nota diventa di sola lettura con la cella aperta: niente altre scritture e ${key} chiude il campo`, async () => {
      const made = await setup(START);
      const input = write(made, "Xyz");
      const written = table("| uno | due |", "| Xyz | tre |");
      same(made, written);

      made.ed.setReadOnly(true);
      typeInto(input, "w");
      same(made, written);

      press(input, key);
      expect(made.parent.querySelector(".tb-input")).toBeNull();
      expect(shown(made.parent)).toEqual([["A", "B"], ["uno", "due"], ["Xyz", "tre"]]);
      same(made, written);

      press(made.grid, "z");
      expect(made.parent.querySelector(".tb-input")).toBeNull();
      same(made, written);
    });
  }

  it("sola lettura con cella aperta e un'altra battuta: chiude il campo, avvisa col testo intero e torna alla griglia", async () => {
    const made = await setup(START);
    const input = write(made, "ab");
    const written = table("| uno | due |", "| ab | tre |");
    same(made, written);

    made.ed.setReadOnly(true);
    typeInto(input, "c");

    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(document.activeElement).toBe(made.grid);
    expect(made.grid.querySelector<HTMLElement>(".tb-sel")!.hidden).toBe(false);
    expect(shown(made.parent)).toEqual([["A", "B"], ["uno", "due"], ["ab", "tre"]]);
    same(made, written);
    expect(told).toHaveBeenCalledWith(t("table.cell.readonly", { text: "abc" }), "info");
  });

  it("sola lettura con cella aperta senza scrivere altro, poi Invio: nessun avviso e nessuna transazione", async () => {
    const made = await setup(START);
    const input = write(made, "ab");
    const written = table("| uno | due |", "| ab | tre |");
    same(made, written);

    made.ed.setReadOnly(true);
    const dispatched = vi.spyOn(made.view, "dispatch");
    press(input, "Enter");

    expect(made.parent.querySelector(".tb-input")).toBeNull();
    expect(told).not.toHaveBeenCalled();
    expect(dispatched).not.toHaveBeenCalled();
    same(made, written);
  });

  for (const close of ["Escape", "Enter", "blur"] as const) {
    it(`sola lettura durante una composizione non scritta, poi ${close}: chiude con l'avviso senza scrivere`, async () => {
      const made = await setup(START);
      const input = write(made, "ab");
      const written = table("| uno | due |", "| ab | tre |");
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      input.value = "abに";
      input.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", isComposing: true, bubbles: true }));

      made.ed.setReadOnly(true);
      const dispatched = vi.spyOn(made.view, "dispatch");
      if (close === "blur") {
        input.blur();
        await Promise.resolve();
      } else {
        press(input, close);
      }

      expect(made.parent.querySelector(".tb-input")).toBeNull();
      expect(shown(made.parent)).toEqual([["A", "B"], ["uno", "due"], ["ab", "tre"]]);
      expect(dispatched).not.toHaveBeenCalled();
      expect(told).toHaveBeenCalledWith(t("table.cell.readonly", { text: "abに" }), "info");
      same(made, written);
    });
  }
});

describe("annulla e ripeti nel campo aperto su Linux", () => {
  const originalExec = Object.getOwnPropertyDescriptor(document, "execCommand");
  const originalPlatform = Object.getOwnPropertyDescriptor(navigator, "platform");
  const listeners: ((event: KeyboardEvent) => void)[] = [];

  async function install(execResult: boolean) {
    Object.defineProperty(navigator, "platform", { value: "Linux x86_64", configurable: true });
    const exec = vi.fn(() => execResult);
    Object.defineProperty(document, "execCommand", { value: exec, configurable: true, writable: true });
    const reached = vi.fn();
    const onDocument = (event: KeyboardEvent) => reached(event);
    document.addEventListener("keydown", onDocument);
    listeners.push(onDocument);
    const made = await setup(START);
    made.grid.focus();
    press(made.grid, "ArrowDown");
    press(made.grid, "F2");
    return { exec, reached, field: cellInput(made.parent) };
  }

  afterEach(() => {
    for (const listener of listeners.splice(0)) document.removeEventListener("keydown", listener);
    if (originalExec) Object.defineProperty(document, "execCommand", originalExec);
    else Reflect.deleteProperty(document, "execCommand");
    if (originalPlatform) Object.defineProperty(navigator, "platform", originalPlatform);
    else Reflect.deleteProperty(navigator, "platform");
  });

  it("Ctrl+Z chiama execCommand(\"undo\"), ferma il tasto e non arriva al documento", async () => {
    const { exec, reached, field } = await install(true);
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    field.dispatchEvent(event);
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith("undo");
    expect(event.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
  });

  it("Ctrl+Y e Ctrl+Maiusc+Z chiamano execCommand(\"redo\")", async () => {
    const { exec, reached, field } = await install(true);
    const y = new KeyboardEvent("keydown", { key: "y", ctrlKey: true, bubbles: true, cancelable: true });
    const shiftZ = new KeyboardEvent("keydown", { key: "Z", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    field.dispatchEvent(y);
    field.dispatchEvent(shiftZ);
    expect(exec.mock.calls).toEqual([["redo"], ["redo"]]);
    expect(y.defaultPrevented).toBe(true);
    expect(shiftZ.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
  });

  it("se execCommand risponde falso, il tasto non viene fermato ma non arriva al documento", async () => {
    const { exec, reached, field } = await install(false);
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    field.dispatchEvent(event);
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith("undo");
    expect(event.defaultPrevented).toBe(false);
    expect(reached).not.toHaveBeenCalled();
  });

  it("Ctrl+Alt+Z e una lettera semplice non chiamano mai execCommand", async () => {
    const { exec, reached, field } = await install(true);
    const altZ = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, altKey: true, bubbles: true, cancelable: true });
    const letter = new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true });
    field.dispatchEvent(altZ);
    field.dispatchEvent(letter);
    expect(exec).not.toHaveBeenCalled();
    expect(altZ.defaultPrevented).toBe(false);
    expect(letter.defaultPrevented).toBe(false);
    expect(reached).not.toHaveBeenCalled();
  });
});
