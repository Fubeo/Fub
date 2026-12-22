// @vitest-environment happy-dom
// Un gesto che chiude la cella aperta (un clic, un comando, un altro foglio)
// prova prima la sua formula, come Invio: rifiutata resta aperta col suo testo,
// e il gesto non si fa. Confermata senza provarla se ne andrebbe col rifiuto.
import { afterEach, describe, expect, it, vi } from "vitest";
import { findTextEditorOrThrow } from "../text/test-support";
import { held } from "./leap-test-support";

vi.setConfig({ testTimeout: 20_000 });

afterEach(() => { vi.restoreAllMocks(); });

/// Il foglio con `text` scritta e non confermata in B4; il motore rifiuta ciò
/// che finisce con «/)».
async function open(text: string) {
  const mounted = await held({
    evaluate: (formula) => {
      if (formula.endsWith("/)")) throw { kind: "bad_args", message: "Formula parse error" };
    },
  });
  mounted.grid.hold(false);
  mounted.viewport.focus();
  mounted.go(3, 1);
  mounted.viewport.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  await mounted.turns();
  mounted.press(mounted.viewport, text[0]!);
  const editor = findTextEditorOrThrow(mounted.host.querySelector<HTMLElement>(".grid-cell-editor")!);
  editor.dispatch({ changes: { from: editor.state.doc.length, insert: text.slice(1) }, selection: { anchor: text.length }, userEvent: "input" });
  const applied = mounted.grid.applied.length;
  const given = mounted.grid.given.length;
  const cell = (): string | null => {
    const field = mounted.host.querySelector<HTMLElement>(".grid-cell-editor");
    return field && !field.hidden ? findTextEditorOrThrow(field).state.doc.toString() : null;
  };
  return {
    ...mounted,
    openText: cell,
    written: () => JSON.stringify(mounted.grid.applied.slice(applied)),
    commands: () => mounted.grid.given.slice(given).map(({ command }) => command.id).filter((id) => id === "home.bold"),
  };
}

type Sheet = Awaited<ReturnType<typeof open>>;

const click = (sheet: Sheet): void => {
  const point = { bubbles: true, cancelable: true, button: 0, pointerId: 7 };
  sheet.cell(1, 0)!.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1 }));
  sheet.viewport.dispatchEvent(new PointerEvent("pointerup", point));
};
const tab = (sheet: Sheet): void => { sheet.host.querySelector<HTMLElement>('.xl-st[data-sheet-id="s2"]')!.click(); };

const GESTURES: ReadonlyArray<readonly [string, (sheet: Sheet) => void, (sheet: Sheet) => unknown, unknown]> = [
  ["un clic su un'altra cella", click, (sheet) => sheet.host.querySelector(".grid-cell.active")?.getAttribute("data-row"), "1"],
  ["il grassetto", (sheet) => { sheet.engine.command("home.bold"); }, (sheet) => sheet.commands(), ["home.bold"]],
  ["un altro foglio", tab, (sheet) => sheet.engine.activeSheetId(), "s2"],
];

describe("un gesto con una formula aperta", () => {
  it.each(GESTURES)("%s: rifiutata, resta aperta col suo testo e il gesto non si fa", async (_name, gesture, state, done) => {
    const sheet = await open("=(1/)");
    gesture(sheet);
    await sheet.turns();
    expect(sheet.openText()).toBe("=(1/)");
    expect(sheet.written()).toBe("[]");
    expect(state(sheet)).not.toEqual(done);
  });

  it.each(GESTURES)("%s: accettata, entra nella sua cella e poi il gesto si fa", async (_name, gesture, state, done) => {
    const sheet = await open("=(1+1)");
    gesture(sheet);
    await sheet.turns();
    expect(sheet.openText()).toBeNull();
    expect(sheet.written()).toContain("=(1+1)");
    expect(state(sheet)).toEqual(done);
  });
});

describe("un comando dato in Modifica, e poi la Visualizzazione", () => {
  it("si applica quando l'host risponde", async () => {
    const sheet = await open("7");
    sheet.press(findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!).contentDOM, "Enter");
    await sheet.turns();
    const before = sheet.changes.length;
    sheet.grid.hold(true);
    expect(sheet.engine.command("home.bold")).toBe(true);
    sheet.engine.setReadOnly(true);
    await sheet.release();
    expect(sheet.commands()).toEqual(["home.bold"]);
    expect(sheet.changes.length).toBeGreaterThan(before);
  });

  it("rifiutato, lo dice", async () => {
    const sheet = await open("7");
    sheet.press(findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!).contentDOM, "Enter");
    await sheet.turns();
    sheet.grid.hold(true);
    sheet.engine.command("home.bold");
    sheet.engine.setReadOnly(true);
    sheet.grid.failCommand({ kind: "permission_denied", message: "bloccata" });
    await sheet.release();
    expect(sheet.notice().textContent).toContain("bloccata");
  });
});

describe("la Visualizzazione con due formule date una dietro l'altra", () => {
  /// La prima confermata con l'host fermo, `second` battuta e lasciata aperta.
  async function second(text: string) {
    const sheet = await open("=(1+1)");
    sheet.grid.hold(true);
    sheet.press(findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!).contentDOM, "Enter");
    for (const key of text) sheet.press(sheet.viewport, key);
    const run = vi.fn();
    const refused = vi.fn();
    const mark = sheet.engine.writesMark();
    sheet.engine.afterHeld(run, refused);
    // Chi chiude ferma il foglio: non è un gesto nuovo di chi scrive.
    expect(sheet.engine.writesMark()).toBe(mark);
    sheet.grid.hold(false);
    await sheet.release();
    await sheet.turns();
    return { sheet, run, refused };
  }

  it("la seconda si prova anche lei: rifiutata resta aperta, e il blocco non arriva", async () => {
    const { sheet, run, refused } = await second("=(2/)");
    expect(sheet.written()).toContain("=(1+1)");
    expect(sheet.written()).not.toContain("=(2/)");
    expect(sheet.openText()).toBe("=(2/)");
    expect(run).not.toHaveBeenCalled();
    expect(refused).toHaveBeenCalledOnce();
  });

  it("accettate tutte e due, il blocco arriva una volta sola", async () => {
    const { sheet, run, refused } = await second("=(2+2)");
    expect(sheet.written()).toContain("=(1+1)");
    expect(sheet.written()).toContain("=(2+2)");
    expect(run).toHaveBeenCalledOnce();
    expect(refused).not.toHaveBeenCalled();
  });
});
