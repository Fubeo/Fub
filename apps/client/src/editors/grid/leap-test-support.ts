// La cartella di prova col motore che non risponde finché lo dice il test:
// per ciò che si preme mentre un salto aspetta (`engine-leap.ts`).
import { afterEach } from "vitest";
import type { GridCommand, GridDialog } from "../../host/contract";
import { findTextEditorOrThrow } from "../text/test-support";
import { settle, workbookHost, workbookMounted } from "./test-support";

/// Ciò che la prova smonta alla sua fine.
export const life: (() => void)[] = [];
afterEach(() => {
  for (const close of life.splice(0)) close();
  document.body.replaceChildren();
});

export const at = (row: number, column: number) => ({ anchor: { row, column }, focus: { row, column } });
type Landing = (command: GridCommand) => { selection: string; active: string };
type HeldOptions = Omit<NonNullable<Parameters<typeof workbookHost>[0]>, "landing"> & {
  readonly landing?: Landing;
  readonly rows?: number;
  readonly extra?: Parameters<typeof workbookMounted>[3];
};

/// Ctrl+Fine porta in B4, una cella che la griglia ha letto; `rows` limita le
/// righe lette, così anche Ctrl+freccia chiede al motore. Il motore risponde
/// quando si chiama `release`.
export async function held(options: HeldOptions = {}) {
  const rows = options.rows ?? Infinity;
  const dialogs: GridDialog[] = [];
  const grid = workbookHost({
    ...options,
    landing: options.landing ?? (() => ({ selection: "B4", active: "B4" })),
    window: (window) => {
      options.window?.(window);
      window.rows = window.rows.slice(0, rows);
      window.cells = window.cells.filter((cell) => window.rows.some((row) => row.id === cell.key.row));
    },
  });
  const mounted = await workbookMounted(grid, "", grid.base, { onDialog: (dialog) => { dialogs.push(dialog); }, ...options.extra });
  life.push(() => mounted.engine.destroy());
  const press = (target: Element, name: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };
  const key = (name: string, init: KeyboardEventInit = {}) => press(mounted.viewport, name, init);
  const ctrl = (name: string) => key(name, { ctrlKey: true });
  const type = (text: string) => { for (const letter of text) key(letter); };
  /// Scrive `text` nella cella attiva dal suo campo, e Invio lì.
  const formula = (text = "=1+1") => {
    key(text[0]!);
    const editor = findTextEditorOrThrow(mounted.host.querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: text.slice(1) }, userEvent: "input" });
    press(editor.contentDOM, "Enter");
  };
  const clipboard = (kind: "copy" | "cut" | "paste", text = "", target: Element = mounted.viewport) => {
    const data = new Map([["text/plain", text]]);
    const event = new Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: {
      getData: (type: string) => data.get(type) ?? "",
      setData: (type: string, value: string) => { data.set(type, value); },
    } });
    target.dispatchEvent(event);
    // Finito il gesto il browser vuota i dati dell'evento.
    data.clear();
  };
  const turns = async (count = 12) => { for (let turn = 0; turn < count; turn += 1) await settle(); };
  const release = async () => {
    grid.hold(false);
    grid.release();
    await turns();
  };
  // Le letture di celle che falliscono, e chi vuol sapere di quelle riuscite.
  let failing = 0;
  const read = grid.host.gridBytesWindow;
  const flaky: typeof read = async (...args) => {
    if (failing > 0) {
      failing -= 1;
      throw new Error("lettura mancata");
    }
    return read(...args);
  };
  Object.assign(grid.host, { gridBytesWindow: flaky });
  const failReads = (count: number) => { failing = count; };
  /// Porta sul foglio «Note», le cui celle non si sono ancora lette: la
  /// lettura è mancata.
  const unreadSheet = async () => {
    failReads(1);
    ctrl("PageDown");
    await turns();
  };
  const shown = (row: number, column: number) => mounted.cell(row, column)?.textContent ?? "";
  const before = shown(0, 0);
  const written = () => grid.applied.flatMap((request) => request.patches.map((patch) => patch.after));
  /// Ogni cella scritta, col foglio: `s1!B4=12`.
  const cells = () => grid.applied.flatMap((request) => request.patches.map(({ cell, after }) =>
    `${cell.sheet}!${String.fromCharCode(65 + Number(cell.column.slice(1)))}${Number(cell.row.slice(1)) + 1}=${after}`));
  grid.hold(true);
  return { ...mounted, grid, key, ctrl, type, press, formula, clipboard, release, turns, failReads, unreadSheet, shown, before, written, cells, dialogs };
}

/// Il foglio con `text` scritta e non confermata in B4; il motore rifiuta ciò
/// che finisce con «/)».
export async function opened(text: string, options: HeldOptions = {}) {
  const mounted = await held({
    ...options,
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
