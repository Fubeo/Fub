// La shell con un foglio davanti, per le prove di ciò che gli succede quando se
// ne va (`sheet-leaving*.e2e.test.ts`). Ogni file ha il suo `vi.mock` dell'host:
// questo tiene il resto.
import { waiter } from "./test-wait";
import fixture from "./__fixtures__/xlsx-grid.json";
import { typeInActiveCell, workbookHost } from "./editors/grid/test-support";
import { findTextEditorOrThrow } from "./editors/text/test-support";
import { t } from "./i18n/strings";
import { mount, settle } from "./shell-e2e-support";

export const DOC = "conti.xlsx";
export const NOTE = "Nota.md";
export const BOARD = "lavagna.canvas";
export const BOARD_TEXT = JSON.stringify({ nodes: [{ id: "foglio", type: "file", file: DOC, x: 0, y: 0, width: 520, height: 260 }], edges: [] });
export const FILES = { [DOC]: "", [BOARD]: BOARD_TEXT, [NOTE]: "Una nota.\n", "Altra.md": "Altra.\n" };
export const wait = waiter(2_000);
export const turns = async (count = 12): Promise<void> => {
  for (let turn = 0; turn < count; turn += 1) await settle();
};

/// Le formule che l'host non legge: quelle lasciate a metà.
export const refuses = (formula: string): void => {
  if (/[+(]$/u.test(formula)) throw { kind: "bad_args", message: "formula incompleta" };
};

export type Workbook = ReturnType<typeof workbookHost>;

/// La shell su un vault con una cartella, aperta e pronta a ricevere tasti.
export async function shell(book: Workbook = workbookHost({ evaluate: refuses })) {
  const written: string[] = [];
  /// I file scritti, col nome che avevano, nello stesso ordine di `written`.
  const writtenTo: string[] = [];
  const { host, startup } = await mount(FILES, [], undefined, [], null, [], (fake) => {
    const api = fake.module.api as unknown as Record<string, (...args: never[]) => Promise<unknown>>;
    const { openDocument, readDocument, writeDocument } = api;
    let revision = fixture.document_revision;
    const source = { text: "", format_id: "xlsx", source_kind: "bytes", text_kind: "grid_journal" };
    const isBook = (id: string): boolean => /\.xls[xm]$/u.test(id);
    Object.assign(api, book.host, {
      openDocument: (id: string, ...rest: never[]) => isBook(id) ? Promise.resolve({ ...source, revision }) : openDocument!(id as never, ...rest),
      readDocument: (id: string, ...rest: never[]) => isBook(id) ? Promise.resolve({ ...source, revision }) : readDocument!(id as never, ...rest),
      writeDocument: (id: string, text: string, ...rest: never[]) => {
        if (!isBook(id)) return writeDocument!(id as never, text as never, ...rest);
        written.push(text);
        writtenTo.push(id);
        revision = book.save(text);
        return Promise.resolve(revision);
      },
    });
  });
  await startup;
  await settle();
  const controller = await import("./state/document-controller");
  const sessions = (await import("./state/document-session")).documentSessions;
  const layout = await import("./state/layout");
  const viewports = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".grid-viewport")];
  const opened = async (): Promise<void> => {
    await wait("il foglio si apre", () => viewports().some((each) => each.querySelector(".grid-cell")));
    await turns();
  };
  // La scheda della shell, non la porta dell'host (`state/open-key.guard.test.ts`).
  const { openDocument: openTab } = controller;
  await openTab(DOC);
  await opened();
  /// Il foglio in vista, o `null` se c'è solo da parte.
  const sheet = (): HTMLElement | null => document.querySelector<HTMLElement>(".pane-editor .grid-viewport");
  const root = (): HTMLElement => sheet()!.closest<HTMLElement>(".pane-editor")!;
  const press = (key: string): void => {
    sheet()!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  };
  /// `text` nella cella scelta, e Invio.
  const enter = (text: string): void => typeInActiveCell(root(), sheet()!, text);
  /// Batte `text` e lascia la cella aperta.
  const leaveOpen = (text: string): void => {
    press(text[0]!);
    const editor = findTextEditorOrThrow(root().querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: text.slice(1) }, userEvent: "input" });
  };
  /// Conferma la cella aperta, come Invio.
  const commit = (): void => {
    root().querySelector<HTMLElement>(".grid-cell-editor .cm-content")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  };
  const openCell = (): string | null =>
    document.querySelector<HTMLElement>(".pane-editor .grid-cell-editor:not([hidden]) .cm-content")?.textContent ?? null;
  const closeTab = (): Promise<void> => controller.closeCurrentTab();
  const answer = async (): Promise<void> => {
    book.hold(false);
    book.release();
    await turns();
  };
  return { host, book, controller, sessions, layout, written, writtenTo, viewports, sheet, press, enter, leaveOpen, commit, openCell, closeTab, answer, opened };
}

export const notices = (): string => [...document.querySelectorAll(".toast, .notice, [role=status], [role=alert]")].map((each) => each.textContent).join("\n");

/// Ciò che l'avviso dice di una formula rifiutata che non può tornare davanti.
export const told = (text: string): string => t("document.refused_text", { name: "conti", text });

/// Gli avvisi a galla che ridicono `text`, uno per uno.
export const toldTimes = (text: string): number =>
  [...document.querySelectorAll(".toast")].filter((each) => each.textContent!.includes(told(text))).length;
export const REFUSED = { kind: "bad_args", message: "RIFIUTO" } as const;

/// Chiude la scheda del foglio, dovunque sia.
export async function closeSheetTab({ layout }: Awaited<ReturnType<typeof shell>>, pane = layout.layout.focus): Promise<void> {
  const { closeTabAt } = await import("./state/document-controller-draw");
  await closeTabAt(pane, layout.pane(pane)!.tabs.findIndex((tab) => tab.k === "doc" && tab.doc.startsWith("conti.")));
}

/// Chiude il riquadro a fuoco, come il comando.
export async function closePane(): Promise<void> {
  const registry = await import("./ui/commands");
  await registry.allCommands().find((entry) => entry.id === "shell.pane.close")!.run!();
}
