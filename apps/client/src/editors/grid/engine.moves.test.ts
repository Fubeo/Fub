// @vitest-environment happy-dom
// Il testo scritto non entra mai in una cella diversa da quella vista: finché
// un comando che può spostare le celle non ha risposto, ciò che si batte
// aspetta; se le celle si sono spostate da fuori, l'avviso riporta il testo.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GridCommand } from "../../host/contract";
import { t } from "../../i18n/strings";
import { gridJournalText, parseGridJournal, recordGridJournal } from "../../state/grid-journal";
import { findTextEditorOrThrow } from "../text/test-support";
import { SheetLayout, STILL_COMMANDS } from "./engine-moves";
import { held, opened } from "./leap-test-support";
import { settle } from "./test-support";

vi.setConfig({ testTimeout: 20_000 });
afterEach(() => { vi.restoreAllMocks(); });

type Sheet = Awaited<ReturnType<typeof held>>;
const field = (sheet: Pick<Sheet, "host">) => findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!);
const give = (id: string, params = "{}", selection = "A1"): GridCommand => ({ id, params, sheet: "s1", selection, active: selection });
const commands = (...given: GridCommand[]): string => gridJournalText({ entries: [], commands: given });
const value = (sheet: Pick<Sheet, "grid">, row: number, column: number, input: string): string => gridJournalText(recordGridJournal(
  parseGridJournal(""), { sheet: "s1", row: `r${row}`, column: `c${column}` }, sheet.grid.disk("s1", `r${row}`, `c${column}`), input));
const refusedText = (text: string): string => t("grid.workbook.refused_text", { text });

/// B4 scelta, e `id` dato col motore che non risponde.
const flying = async (id: string, params = "{}", options: Parameters<typeof held>[0] = {}): Promise<Sheet> => {
  const sheet = await held(options);
  sheet.grid.hold(false);
  sheet.viewport.focus();
  sheet.go(3, 1);
  sheet.viewport.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  await sheet.turns();
  sheet.grid.hold(true);
  sheet.engine.command(id, params);
  await sheet.turns();
  return sheet;
};

describe("ciò che si batte con un comando in volo", () => {
  it.each([
    ["home.insertRows", "{}"],
    ["home.deleteRows", "{}"],
    ["home.insertCells", '{"shift":"down"}'],
    ["home.deleteCells", '{"shift":"row"}'],
    ["insert.table", '{"header":false}'],
    ["data.subtotal", "{}"],
    ["sheet.moveColumns", "{}"],
    ["edit.undo", "{}"],
  ])("%s %s: aspetta la risposta, e si scrive sul foglio nuovo", async (id, params) => {
    const sheet = await flying(id, params);
    sheet.type("12");
    sheet.key("Enter");
    await sheet.turns();
    // Niente si apre né si scrive sul foglio di prima, e chi salva lo sa.
    expect(sheet.engine.editingDraft()).toBeNull();
    expect(sheet.cells()).toEqual([]);
    expect(sheet.engine.commitPending()).toBeInstanceOf(Promise);
    await sheet.release();
    expect(sheet.cells()).toEqual(["s1!B4=12"]);
    expect(sheet.shown(3, 1)).toBe("12");
  });

  it("un comando di formato non fa aspettare", async () => {
    const sheet = await flying("home.bold");
    sheet.key("9");
    expect(sheet.engine.editingDraft()).toBe("9");
    sheet.press(field(sheet).contentDOM, "Enter");
    expect(sheet.shown(3, 1)).toBe("9");
    await sheet.release();
    expect(sheet.cells()).toEqual(["s1!B4=9"]);
  });

  it("un clic dato sul foglio di prima e il testo dopo: non entra, e si dice", async () => {
    const sheet = await flying("home.insertRows");
    sheet.go(1, 1);
    sheet.viewport.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    sheet.type("12");
    sheet.key("Enter");
    await sheet.release();
    expect(sheet.cells()).toEqual([]);
    expect(sheet.notice().textContent).toContain(refusedText("12"));
  });

  it("il comando rifiutato: le celle sono dov'erano, e anche il clic vale", async () => {
    const sheet = await flying("home.insertRows");
    sheet.grid.failCommand({ kind: "bad_args", message: "no" });
    sheet.go(1, 1);
    sheet.viewport.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    sheet.type("9");
    sheet.key("Enter");
    await sheet.release();
    expect(sheet.cells()).toEqual(["s1!B2=9"]);
  });

  it("una riga eliminata e l'Annulla subito dopo: il testo entra, senza avvisi", async () => {
    const sheet = await flying("home.deleteRows");
    sheet.engine.command("edit.undo");
    sheet.key("9");
    sheet.key("Enter");
    await sheet.release();
    expect(sheet.cells()).toEqual(["s1!B4=9"]);
    expect(sheet.notice().textContent).not.toContain("«9»");
  });

  it("la cartella si riapre senza il comando in volo: il testo va nella cella vista", async () => {
    const sheet = await flying("home.insertRows");
    sheet.type("9");
    sheet.key("Enter");
    sheet.engine.syncDoc(value(sheet, 0, 0, "x"));
    await sheet.release();
    expect(sheet.cells()).toEqual(["s1!B4=9"]);
  });
});

describe("le celle spostate da fuori mentre si scrive", () => {
  it.each([
    ["una riga inserita", give("home.insertRows")],
    ["un comando che non si conosce", give("domani.sposta")],
  ])("%s da un altro riquadro: la cella si chiude, e l'avviso ha il testo", async (_name, command) => {
    const sheet = await opened("9");
    sheet.engine.syncDoc(commands(command));
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBeNull();
    expect(sheet.notice().textContent).toContain(refusedText("9"));
    expect(sheet.engine.refusal().count).toBe(1);
    sheet.key("Enter");
    await sheet.turns();
    expect(sheet.written()).toBe("[]");
  });

  it("Invio prima che la cartella si sia riaperta: il foglio non cambia", async () => {
    const sheet = await opened("9");
    const changes = sheet.changes.length;
    sheet.engine.syncDoc(commands(give("home.insertRows")));
    sheet.press(field(sheet).contentDOM, "Enter");
    await sheet.turns();
    expect(sheet.written()).toBe("[]");
    expect(sheet.changes).toHaveLength(changes);
    expect(sheet.notice().textContent).toContain(refusedText("9"));
  });

  it.each([
    ["un valore", (sheet: Pick<Sheet, "grid">) => value(sheet, 0, 0, "x")],
    ["un formato", () => commands(give("home.bold"))],
  ])("%s da un altro riquadro: la cella resta aperta, ed entra dov'era", async (_name, text) => {
    const sheet = await opened("9");
    sheet.engine.syncDoc(text(sheet));
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("9");
    sheet.press(field(sheet).contentDOM, "Enter");
    await sheet.turns();
    expect(sheet.cells().slice(-1)).toEqual(["s1!B4=9"]);
  });

  it("il salvataggio di una riga inserita: la cella resta aperta, ed entra dov'era", async () => {
    let writing: Promise<void> | null = null;
    const sheet = await opened("9", { extra: { writing: () => writing } });
    sheet.engine.command("home.insertRows");
    await sheet.turns();
    sheet.key("7");
    expect(sheet.engine.editingDraft()).toBe("7");
    writing = Promise.resolve();
    sheet.grid.save(sheet.engine.getDoc());
    sheet.engine.syncDoc("");
    writing = null;
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBe("7");
    sheet.press(field(sheet).contentDOM, "Enter");
    await sheet.turns();
    expect(sheet.cells().slice(-1)).toEqual(["s1!B4=7"]);
  });

  it("il file cambiato da fuori, con qualcosa di diverso accanto: il testo va nell'avviso", async () => {
    let other = false;
    const sheet = await opened("9", { window: (window) => { if (other) window.cells = window.cells.filter((cell) => cell.key.row !== "r0"); } });
    other = true;
    sheet.grid.save("");
    sheet.engine.syncDoc("");
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBeNull();
    expect(sheet.notice().textContent).toContain(refusedText("9"));
  });

  it("la cella aperta e non toccata si chiude senza dire niente", async () => {
    const sheet = await opened("9");
    sheet.press(field(sheet).contentDOM, "Escape");
    await settle();
    sheet.key("F2");
    expect(sheet.engine.editingDraft()).not.toBeNull();
    sheet.engine.syncDoc(commands(give("home.insertRows")));
    await sheet.turns();
    expect(sheet.engine.editingDraft()).toBeNull();
    expect(sheet.notice().textContent).not.toContain(t("grid.draft.moved"));
  });
});

describe("Annulla tenuto durante un salvataggio", () => {
  it("il testo di prima non entra: il passo più vecchio resta", async () => {
    let writing: Promise<void> | null = null;
    let end = (): void => {};
    const sheet = await opened("5", { extra: { writing: () => writing } });
    sheet.press(field(sheet).contentDOM, "Enter");
    await sheet.turns();
    sheet.go(1, 1);
    sheet.key("9");
    writing = new Promise((resolve) => { end = resolve; });
    sheet.grid.failApply({ kind: "permission_denied", message: "bloccata" });
    sheet.grid.hold(true);
    sheet.press(field(sheet).contentDOM, "Enter");
    sheet.ctrl("z");
    await sheet.release();
    sheet.grid.failApply(null);
    // Il salvataggio finisce: la cartella si riapre sui byte nuovi.
    const given = sheet.grid.given.length;
    sheet.grid.save(sheet.engine.getDoc());
    sheet.engine.syncDoc("");
    writing = null;
    end();
    await sheet.turns();
    expect(sheet.grid.given.slice(given).map(({ command }) => command.id).filter((id) => id === "edit.undo")).toEqual([]);
    expect(sheet.shown(3, 1)).toBe("5");
    expect(sheet.notice().textContent).toContain(refusedText("9"));
  });
});

describe("dove stanno le celle", () => {
  const insert = give("home.insertRows");
  const at = (...journal: GridCommand[]): SheetLayout => {
    const layout = new SheetLayout();
    layout.reset("a", commands(...journal));
    layout.confirm(journal);
    layout.see();
    return layout;
  };
  const moved = (layout: SheetLayout, ...journal: GridCommand[]): boolean => {
    layout.confirm(journal);
    return layout.see();
  };

  it("cambia con un comando che può spostare, anche sconosciuto, e non con gli altri", () => {
    for (const id of ["home.insertRows", "data.sort", "fub.restore", "domani.sposta"]) expect(moved(at(), give(id)), id).toBe(true);
    for (const id of STILL_COMMANDS) expect(moved(at(), give(id)), id).toBe(false);
  });

  it("un Annulla la riporta, e ciò che si era scritto vale ancora", () => {
    const layout = at();
    const patch = {};
    layout.stamp(patch);
    layout.confirm([insert]);
    expect(layout.stale(patch)).toBe(true);
    layout.confirm([]);
    expect(layout.stale(patch)).toBe(false);
  });

  it("dove cadono le celle può dipendere dai valori scritti prima", () => {
    const five = give("range.setValues", '{"range":"A1","values":[[5]]}');
    expect(moved(at(insert), five, insert)).toBe(true);
    expect(moved(at(insert), insert, five)).toBe(false);
  });

  it("un salvataggio non la cambia, un file cambiato da fuori sì", () => {
    const window = (text: string) => ({ rowStart: 0, columnStart: 0, rows: ["r0"], columns: ["c0"], inputs: new Map([["r0\u0000c0", text]]) });
    const reopened = (saving: boolean, after: GridCommand[], text = "x"): boolean => {
      const layout = at(insert, give("home.bold"));
      layout.reopen("b", commands(insert, give("home.bold")), commands(...after), saving, () => [window("x")]);
      layout.opened(commands(...after), [window(text)], undefined);
      return moved(layout, ...after);
    };
    expect(reopened(true, [])).toBe(false);
    expect(reopened(true, [give("home.bold")])).toBe(false);
    expect(reopened(true, [give("home.insertRows", "{}", "A9")])).toBe(true);
    expect(reopened(false, [])).toBe(true);
    // Gli stessi comandi su byte dove non si vede niente di diverso.
    expect(reopened(false, [insert, give("home.bold")])).toBe(false);
    expect(reopened(false, [insert, give("home.bold")], "y")).toBe(true);
  });
});
