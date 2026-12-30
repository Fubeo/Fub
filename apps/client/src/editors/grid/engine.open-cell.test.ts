// @vitest-environment happy-dom
// Ciò che chiude la cella aperta da fuori (Annulla e Ripeti della barra,
// un'altra cella che si apre, la sola lettura) non butta il testo che si sta
// scrivendo: lo registra, lo lascia aperto se il motore lo rifiuta, o lo ridice.
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n/strings";
import { findTextEditorOrThrow } from "../text/test-support";
import { gridJournalText, parseGridJournal, recordGridJournal } from "../../state/grid-journal";
import { gridContextMenu } from "./menu";
import { opened } from "./leap-test-support";

vi.setConfig({ testTimeout: 20_000 });

afterEach(() => { vi.restoreAllMocks(); });

type Sheet = Awaited<ReturnType<typeof opened>>;

const bar = (sheet: Sheet) => findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-formula-editor")!);
const barText = (sheet: Sheet): string => bar(sheet).state.doc.toString();
const active = (sheet: Sheet): string => {
  const { row, column } = sheet.engine.selection().anchor;
  return `${row},${column}`;
};
/// Un doppio clic su B2, coi suoi due clic.
const doubleClick = (sheet: Sheet): void => {
  const cell = sheet.cell(1, 1)!;
  const point = { bubbles: true, cancelable: true, button: 0, pointerId: 7 };
  vi.spyOn(document, "elementFromPoint").mockReturnValue(cell);
  for (let press = 0; press < 2; press += 1) {
    sheet.cell(1, 1)!.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1 }));
    sheet.viewport.dispatchEvent(new PointerEvent("pointerup", point));
  }
  sheet.viewport.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
};
/// Il foglio con `text` nella barra della formula, sulla cella B4.
async function inBar(text: string): Promise<Sheet> {
  const sheet = await opened("7");
  sheet.press(findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!).contentDOM, "Escape");
  await sheet.turns();
  const editor = bar(sheet);
  editor.focus();
  await sheet.turns();
  editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text }, selection: { anchor: text.length }, userEvent: "input" });
  expect(sheet.engine.editingDraft()).toBe(text);
  return sheet;
}

describe("Annulla e Ripeti dalla barra con una cella aperta", () => {
  it.each(["9", "=(1+1)"])("%s: Annulla toglie il testo appena scritto, e Ripeti lo riporta", async (text) => {
    const sheet = await opened(text);
    const before = sheet.shown(3, 1);
    expect(sheet.engine.command("edit.undo")).toBe(true);
    await sheet.turns();
    expect(sheet.openText()).toBeNull();
    expect(sheet.written()).toContain(text);
    expect(sheet.shown(3, 1)).not.toBe(text);
    expect(before).not.toBe("");
    sheet.engine.command("edit.redo");
    await sheet.turns();
    expect(sheet.shown(3, 1)).toBe(text);
  });

  it.each(["edit.undo", "edit.redo"])("%s con una formula rifiutata: resta aperta, e il passo non si fa", async (id) => {
    const sheet = await opened("=(1/)");
    const given = sheet.grid.given.length;
    sheet.engine.command(id);
    await sheet.turns();
    expect(sheet.openText()).toBe("=(1/)");
    expect(sheet.written()).toBe("[]");
    expect(sheet.grid.given.slice(given).filter(({ command }) => command.id === id)).toEqual([]);
  });

  it("Ripeti con un testo aperto lo registra, e non c'è più niente da ripetere", async () => {
    const sheet = await opened("9");
    sheet.engine.command("edit.redo");
    await sheet.turns();
    expect(sheet.shown(3, 1)).toBe("9");
  });

  it("l'host che tarda: il testo entra, poi il passo lo toglie", async () => {
    const sheet = await opened("9");
    sheet.grid.hold(true);
    sheet.engine.command("edit.undo");
    await sheet.turns();
    await sheet.release();
    expect(sheet.written()).toContain("9");
    expect(sheet.shown(3, 1)).not.toBe("9");
  });

  it("l'host che rifiuta il testo: lo si legge nell'avviso", async () => {
    const sheet = await opened("9");
    sheet.grid.failApply({ kind: "permission_denied", message: "bloccata" });
    sheet.engine.command("edit.undo");
    await sheet.turns();
    expect(sheet.notice().textContent).toContain(t("grid.workbook.refused_text", { text: "9" }));
  });

  it("la cella aperta e non toccata si chiude, e il passo si fa", async () => {
    const sheet = await opened("9");
    sheet.press(findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!).contentDOM, "Enter");
    await sheet.turns();
    sheet.go(3, 1);
    sheet.key("F2");
    expect(sheet.openText()).toBe("9");
    const applied = sheet.grid.applied.length;
    sheet.engine.command("edit.undo");
    await sheet.turns();
    expect(sheet.openText()).toBeNull();
    expect(sheet.grid.applied.length).toBe(applied);
    expect(sheet.shown(3, 1)).not.toBe("9");
  });
});

describe("un'altra cella che si apre", () => {
  it("doppio clic con una formula rifiutata nella barra: resta davanti a chi scrive", async () => {
    const sheet = await inBar("=(1/)");
    doubleClick(sheet);
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("=(1/)");
    expect(barText(sheet)).toBe("=(1/)");
    expect(sheet.written()).toBe("[]");
  });

  it("doppio clic con la formula già rifiutata, e il fuoco altrove", async () => {
    const sheet = await inBar("=(1/)");
    bar(sheet).contentDOM.blur();
    await sheet.turns();
    doubleClick(sheet);
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("=(1/)");
    expect(barText(sheet)).toBe("=(1/)");
    expect(sheet.written()).toBe("[]");
  });

  it.each(["9", "=(1+1)"])("doppio clic con %s nella barra: entra nella sua cella, e l'altra si apre", async (text) => {
    const sheet = await inBar(text);
    doubleClick(sheet);
    await sheet.turns();
    expect(sheet.written()).toContain(text);
    expect(sheet.shown(3, 1)).toBe(text);
    expect(active(sheet)).toBe("1,1");
    expect(sheet.openText()).not.toBeNull();
    expect(sheet.openText()).not.toBe(text);
  });

  it("doppio clic con la barra non toccata: niente si scrive, e l'altra si apre", async () => {
    const sheet = await inBar("9");
    const editor = bar(sheet);
    sheet.press(editor.contentDOM, "Escape");
    await sheet.turns();
    editor.focus();
    await sheet.turns();
    doubleClick(sheet);
    await sheet.turns();
    expect(sheet.written()).toBe("[]");
    expect(active(sheet)).toBe("1,1");
    expect(sheet.openText()).not.toBeNull();
  });

  it("un clic altrove con la formula rifiutata nella barra: la barra la mostra ancora", async () => {
    const sheet = await inBar("=(1/)");
    bar(sheet).contentDOM.blur();
    await sheet.turns();
    const point = { bubbles: true, cancelable: true, button: 0, pointerId: 7 };
    sheet.cell(1, 0)!.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1 }));
    sheet.viewport.dispatchEvent(new PointerEvent("pointerup", point));
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("=(1/)");
    expect(barText(sheet)).toBe("=(1/)");
    expect(sheet.written()).toBe("[]");
  });

  it("F2 con una formula rifiutata nella barra: la stessa cella la prende col suo testo", async () => {
    const sheet = await inBar("=(1/)");
    bar(sheet).contentDOM.blur();
    await sheet.turns();
    sheet.viewport.focus();
    sheet.key("F2");
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("=(1/)");
    expect(barText(sheet)).toBe("=(1/)");
    expect(sheet.written()).toBe("[]");
  });

  it("la barra della formula dopo aver spostato la scelta: il testo resta della sua cella", async () => {
    const sheet = await opened("=(1/)");
    sheet.press(findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!).contentDOM, "Enter");
    await sheet.turns();
    // Ctrl con una freccia sposta la scelta, e la formula resta aperta.
    sheet.viewport.focus();
    sheet.ctrl("ArrowUp");
    await sheet.turns();
    const [row, column] = active(sheet).split(",").map(Number) as [number, number];
    expect([row, column]).not.toEqual([3, 1]);
    const editor = bar(sheet);
    editor.focus();
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("=(1/)");
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: "=(1+1)" }, userEvent: "input" });
    sheet.press(editor.contentDOM, "Enter");
    await sheet.turns();
    expect(sheet.shown(3, 1)).toBe("=(1+1)");
    expect(sheet.shown(row, column)).not.toBe("=(1+1)");
  });
});

describe("la sola lettura data di colpo a una cella aperta", () => {
  it.each(["9", "=(1/)"])("%s: non si scrive più, e l'avviso lo riporta", async (text) => {
    const sheet = await opened(text);
    const refused = vi.fn();
    sheet.engine.watchRefused(refused);
    sheet.engine.setReadOnly(true);
    await sheet.turns();
    expect(sheet.openText()).toBeNull();
    expect(sheet.written()).toBe("[]");
    expect(sheet.notice().textContent).toContain(t("grid.workbook.refused_text", { text }));
    expect(refused).toHaveBeenCalledWith({ reason: t("grid.draft.locked"), text });
  });

  it("una cella non toccata si chiude senza dire niente", async () => {
    const sheet = await opened("9");
    sheet.press(findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!).contentDOM, "Escape");
    sheet.key("F2");
    const refused = vi.fn();
    sheet.engine.watchRefused(refused);
    const said = sheet.notice().textContent;
    sheet.engine.setReadOnly(true);
    expect(sheet.openText()).toBeNull();
    expect(sheet.notice().textContent).toBe(said);
    expect(refused).not.toHaveBeenCalled();
  });
});

const field = (sheet: Pick<Sheet, "host">) => findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!);
/// La formula rifiutata in B4, ancora aperta, col fuoco sul foglio.
async function refused(options: Parameters<typeof opened>[1] = {}): Promise<Sheet> {
  const sheet = await opened("=(1/)", options);
  sheet.press(field(sheet).contentDOM, "Enter");
  await sheet.turns();
  sheet.viewport.focus();
  await sheet.turns();
  return sheet;
}

describe("Annulla quando il testo di prima non entra", () => {
  /// 5 in B4, confermato e accettato.
  const withStep = async (): Promise<Sheet> => {
    const sheet = await opened("5");
    sheet.press(field(sheet).contentDOM, "Enter");
    await sheet.turns();
    expect(sheet.shown(3, 1)).toBe("5");
    return sheet;
  };
  const history = (sheet: Sheet): string[] => sheet.grid.given.map(({ command }) => command.id).filter((id) => id.startsWith("edit."));

  it.each([
    ["9 aperto, dalla barra", "9", (sheet: Sheet) => { sheet.engine.command("edit.undo"); }],
    ["=1+1 aperta, dalla barra", "=1+1", (sheet: Sheet) => { sheet.engine.command("edit.undo"); }],
    ["9 confermato, poi Ctrl+Z", "9", (sheet: Sheet) => { sheet.press(field(sheet).contentDOM, "Enter"); sheet.ctrl("z"); }],
    ["9 confermato, poi Ripeti", "9", (sheet: Sheet) => { sheet.press(field(sheet).contentDOM, "Enter"); sheet.engine.command("edit.redo"); }],
  ])("%s: il passo vecchio resta, e l'avviso col testo anche", async (_name, text, act) => {
    const sheet = await withStep();
    sheet.go(1, 1);
    sheet.key(text[0]!);
    const editor = field(sheet);
    editor.dispatch({ changes: { from: 1, insert: text.slice(1) }, selection: { anchor: text.length }, userEvent: "input" });
    sheet.grid.failApply({ kind: "permission_denied", message: "bloccata" });
    act(sheet);
    await sheet.turns();
    expect(sheet.shown(3, 1)).toBe("5");
    expect(history(sheet)).toEqual([]);
    expect(sheet.notice().textContent).toContain(t("grid.workbook.refused_text", { text }));
    // Un Annulla dato dopo aver letto il rifiuto si fa.
    sheet.grid.failApply(null);
    sheet.engine.command("edit.undo");
    await sheet.turns();
    expect(sheet.shown(3, 1)).not.toBe("5");
  });
});

describe("il puntatore con la barra della formula aperta", () => {
  const point = { bubbles: true, cancelable: true, button: 0, pointerId: 7 };
  const sized = (sheet: Sheet): void => {
    Object.defineProperty(sheet.viewport, "clientWidth", { configurable: true, value: 600 });
    Object.defineProperty(sheet.viewport, "clientHeight", { configurable: true, value: 400 });
  };

  it.each(["9", "=(1+"])("la barra di scorrimento non conferma %s: si continua a scrivere", async (text) => {
    const sheet = await inBar(text);
    sized(sheet);
    sheet.viewport.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1, clientX: 607, clientY: 200 }));
    // Come il browser: il fuoco passa al foglio, se nessuno lo ferma.
    const mouse = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, clientX: 607, clientY: 200 });
    if (sheet.viewport.dispatchEvent(mouse)) sheet.viewport.focus();
    sheet.viewport.dispatchEvent(new PointerEvent("pointerup", { ...point, clientX: 607, clientY: 260 }));
    await sheet.turns();
    const editor = bar(sheet);
    editor.dispatch({ changes: { from: text.length, insert: "1" }, userEvent: "input" });
    expect(sheet.engine.editingDraft()).toBe(`${text}1`);
    expect(sheet.written()).toBe("[]");
  });

  it.each([
    ["la barra a destra", { clientX: 607, clientY: 200 }],
    ["la barra in basso", { clientX: 200, clientY: 407 }],
  ])("nella cella aperta %s fa scorrere e non conferma; il vuoto oltre le celle conferma", async (_name, at) => {
    const sheet = await opened("9");
    sized(sheet);
    const press = (where: { clientX: number; clientY: number }): void => {
      sheet.viewport.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1, ...where }));
      const mouse = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ...where });
      if (sheet.viewport.dispatchEvent(mouse)) sheet.viewport.focus();
      sheet.viewport.dispatchEvent(new PointerEvent("pointerup", { ...point, ...where }));
    };
    press(at);
    await sheet.turns();
    field(sheet).dispatch({ changes: { from: 1, insert: "1" }, userEvent: "input" });
    expect(sheet.engine.editingDraft()).toBe("91");
    expect(sheet.written()).toBe("[]");
    press({ clientX: 599, clientY: 399 });
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBeNull();
    expect(sheet.shown(3, 1)).toBe("91");
  });

  it("la barra di scorrimento con la barra della formula non toccata: niente cambia", async () => {
    const sheet = await inBar("9");
    sized(sheet);
    sheet.cell(1, 0)!.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1, clientX: 80, clientY: 50 }));
    await sheet.turns();
    expect(sheet.shown(3, 1)).toBe("9");
  });

  const chart = (sheet: Sheet) => [...sheet.host.querySelectorAll<HTMLElement>(".grid-object")].find((element) => element.dataset.object === "chart:3")!;
  it.each(["touch", "mouse"])("%s su un grafico con una formula rifiutata: resta aperta", async (pointerType) => {
    const sheet = await inBar("=(1/)");
    chart(sheet).dispatchEvent(new PointerEvent("pointerdown", { ...point, pointerType, buttons: 1 }));
    sheet.viewport.dispatchEvent(new PointerEvent("pointerup", { ...point, pointerType }));
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("=(1/)");
    expect(sheet.written()).toBe("[]");
    expect(sheet.engine.selectedObject()).toBeNull();
  });

  it.each(["9", "=(1+1)"])("un dito su un grafico con %s: entra, e il grafico è scelto", async (text) => {
    const sheet = await inBar(text);
    chart(sheet).dispatchEvent(new PointerEvent("pointerdown", { ...point, pointerType: "touch", buttons: 1 }));
    sheet.viewport.dispatchEvent(new PointerEvent("pointerup", { ...point, pointerType: "touch" }));
    await sheet.turns();
    expect(sheet.shown(3, 1)).toBe(text);
    expect(sheet.engine.selectedObject()?.kind).toBe("chart");
  });

  /// Il tasto destro su `element`, e quante volte il menu si apre.
  const right = async (sheet: Sheet, element: Element): Promise<string[]> => {
    const menus: string[] = [];
    sheet.host.addEventListener("contextmenu", (event) => {
      if (event.defaultPrevented) return;
      const menu = gridContextMenu({ engine: sheet.engine, tray: () => null }, { x: event.clientX, y: event.clientY });
      if (menu) menus.push(menu.target.kind);
    });
    const key = (element as HTMLElement).dataset.object;
    vi.spyOn(document, "elementFromPoint").mockImplementation(() => key ? chart(sheet) : element);
    element.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 30, clientY: 30 }));
    await sheet.turns();
    return menus;
  };
  it.each([
    ["una cella", (sheet: Sheet) => sheet.cell(1, 0)!],
    ["un grafico", chart],
  ])("il tasto destro su %s con una formula rifiutata: resta aperta, senza menu", async (_name, on) => {
    const sheet = await refused();
    expect(await right(sheet, on(sheet))).toEqual([]);
    expect(sheet.engine.editingDraft()).toBe("=(1/)");
    expect(sheet.written()).toBe("[]");
  });

  it.each([
    ["una cella", (sheet: Sheet) => sheet.cell(1, 0)!, "cell"],
    ["un grafico", chart, "object"],
  ])("il tasto destro su %s con una formula buona: entra, e il menu si apre una volta", async (_name, on, kind) => {
    const sheet = await refused();
    const editor = field(sheet);
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: "=(1+1)" }, userEvent: "input" });
    expect(await right(sheet, on(sheet))).toEqual([kind]);
    expect(sheet.shown(3, 1)).toBe("=(1+1)");
  });
});

describe("la barra della formula di una cella aperta", () => {
  it("si scrive anche se la scelta è su una cella bloccata", async () => {
    const sheet = await refused({
      window: (window) => {
        for (const cell of window.cells) if (cell.key.column === "c1" && cell.key.row !== "r3") cell.lock = "merged";
      },
    });
    sheet.ctrl("ArrowUp");
    await sheet.turns();
    expect(active(sheet)).not.toBe("3,1");
    bar(sheet).focus();
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("=(1/)");
    expect(bar(sheet).state.readOnly).toBe(false);
    sheet.press(bar(sheet).contentDOM, "Escape");
    await sheet.turns();
    expect(bar(sheet).state.readOnly).toBe(true);
  });

  it("«la cella è cambiata» resta passando dalla cella alla barra, e viceversa", async () => {
    const sheet = await opened("7");
    const other = parseGridJournal("");
    const text = gridJournalText(recordGridJournal(other, { sheet: "s1", row: "r3", column: "c1" }, sheet.grid.disk("s1", "r3", "c1"), "altro"));
    sheet.engine.syncDoc(text);
    await sheet.turns();
    const warning = sheet.host.querySelector<HTMLElement>(".grid-draft-notice")!;
    expect(warning.hidden).toBe(false);
    bar(sheet).focus();
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("7");
    expect(warning.hidden).toBe(false);
    [...warning.querySelectorAll("button")].find((button) => button.textContent === t("grid.draft.take"))!.click();
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBeNull();
    expect(sheet.shown(3, 1)).toBe("altro");
  });

  it("«la cella è cambiata» si sceglie col tasto Tab anche dalla barra", async () => {
    const sheet = await inBar("9");
    sheet.engine.syncDoc(gridJournalText(recordGridJournal(parseGridJournal(""), { sheet: "s1", row: "r3", column: "c1" }, sheet.grid.disk("s1", "r3", "c1"), "altro")));
    await sheet.turns();
    const warning = sheet.host.querySelector<HTMLElement>(".grid-draft-notice")!;
    expect(warning.hidden).toBe(false);
    const take = [...warning.querySelectorAll("button")].find((button) => button.textContent === t("grid.draft.take"))!;
    take.focus();
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("9");
    take.click();
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBeNull();
    expect(sheet.shown(3, 1)).toBe("altro");
  });

  it("un altro riquadro cambia la cella e poi annulla: l'avviso se ne va, la bozza resta", async () => {
    const sheet = await opened("7");
    const key = { sheet: "s1", row: "r3", column: "c1" };
    sheet.engine.syncDoc(gridJournalText(recordGridJournal(parseGridJournal(""), key, sheet.grid.disk("s1", "r3", "c1"), "altro")));
    await sheet.turns();
    const warning = sheet.host.querySelector<HTMLElement>(".grid-draft-notice")!;
    expect(warning.hidden).toBe(false);
    sheet.engine.syncDoc("");
    await sheet.turns();
    expect([warning.hidden, sheet.engine.editingDraft()]).toEqual([true, "7"]);
  });
});

describe("un testo che non ha più dove stare", () => {
  it("Ctrl+Invio su una selezione non ancora letta: l'avviso lo riporta", async () => {
    // Un rifiuto fa rileggere il foglio, e la lettura non arriva.
    const sheet = await opened("5");
    sheet.grid.hold(true);
    sheet.press(field(sheet).contentDOM, "Enter");
    sheet.go(1, 1);
    sheet.key("9");
    sheet.grid.failApply({ kind: "permission_denied", message: "bloccata" });
    sheet.failReads(20);
    await sheet.release();
    sheet.press(field(sheet).contentDOM, "Enter", { ctrlKey: true });
    await sheet.turns();
    expect(sheet.written()).not.toContain('"9"');
    expect(sheet.notice().textContent).toContain(t("grid.workbook.refused_text", { text: "9" }));
  });

  it("la riga nascosta da fuori mentre si scrive: l'avviso riporta il testo", async () => {
    let hidden = false;
    const sheet = await opened("9", { window: (window) => { for (const row of window.rows) if (hidden && row.index === 3) row.hidden = true; } });
    hidden = true;
    sheet.engine.syncDoc(gridJournalText(recordGridJournal(parseGridJournal(""), { sheet: "s1", row: "r0", column: "c0" }, sheet.grid.disk("s1", "r0", "c0"), "x")));
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBeNull();
    expect(sheet.notice().textContent).toContain(t("grid.workbook.refused_text", { text: "9" }));
  });
});
