// @vitest-environment happy-dom
// Chi salva, o rilegge il disco cambiato da fuori, registra il testo della
// cella aperta: se ci si sta scrivendo la cella resta aperta, e i tasti dopo
// continuano quel testo.
import { describe, expect, it, vi } from "vitest";
import { findTextEditorOrThrow } from "../text/test-support";
import { opened } from "./leap-test-support";

vi.setConfig({ testTimeout: 20_000 });

type Sheet = Awaited<ReturnType<typeof opened>>;
const field = (sheet: Sheet) => findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!);
const add = (sheet: Sheet, text: string): void => {
  const editor = field(sheet);
  const end = editor.state.doc.length;
  editor.dispatch({ changes: { from: end, insert: text }, selection: { anchor: end + text.length }, userEvent: "input" });
};

describe("registrare la cella in cui si scrive", () => {
  it.each([["88", "9", "889"], ["=1+1", "+2", "=1+1+2"]])("%s resta aperta, e ciò che si scrive dopo la continua", async (text, more, whole) => {
    const sheet = await opened(text);
    field(sheet).focus();
    await sheet.engine.commitPending(true);
    await sheet.turns();
    expect(sheet.written()).toContain(`"${text}"`);
    expect(sheet.openText()).toBe(text);
    expect(sheet.engine.pendingText()).toBeNull();
    expect(field(sheet).contentDOM.contains(document.activeElement)).toBe(true);
    add(sheet, more);
    sheet.press(field(sheet).contentDOM, "Enter");
    await sheet.turns();
    expect(sheet.written()).toContain(`"${whole}"`);
    expect(sheet.openText()).toBeNull();
  });

  it("Annulla toglie il testo registrato", async () => {
    const sheet = await opened("88");
    const before = sheet.before;
    field(sheet).focus();
    await sheet.engine.commitPending(true);
    sheet.engine.command("edit.undo");
    await sheet.turns();
    expect(sheet.openText()).toBeNull();
    expect(sheet.shown(3, 1)).not.toBe("88");
    expect(sheet.shown(0, 0)).toBe(before);
  });

  it("Esc dopo la registrazione chiude la cella col testo registrato", async () => {
    const sheet = await opened("88");
    field(sheet).focus();
    await sheet.engine.commitPending(true);
    add(sheet, "9");
    sheet.press(field(sheet).contentDOM, "Escape");
    await sheet.turns();
    expect(sheet.shown(3, 1)).toBe("88");
  });

  it("col fuoco altrove la cella si chiude", async () => {
    const sheet = await opened("88");
    (document.activeElement as HTMLElement | null)?.blur();
    await sheet.engine.commitPending(true);
    await sheet.turns();
    expect(sheet.openText()).toBeNull();
    expect(sheet.shown(3, 1)).toBe("88");
  });

  it("chi chiude la chiude, anche mentre ci si scrive", async () => {
    const sheet = await opened("88");
    field(sheet).focus();
    await sheet.engine.commitPending();
    await sheet.turns();
    expect(sheet.openText()).toBeNull();
    expect(sheet.shown(3, 1)).toBe("88");
  });
});
