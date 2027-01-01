// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { mountMarkdownSurface, type MarkdownSurface } from "../surface";
import { BLOCK_MOVE_ACTION, BLOCK_SYNC_ACTION, TABLE_SHEET_ACTION } from "../cursor-actions";
import type { MoveRequest } from "./move-to";
import type { SyncRequest } from "./sync-to";

const mounted: { ed: MarkdownSurface; parent: HTMLElement }[] = [];
afterEach(() => {
  for (const { ed, parent } of mounted.splice(0)) {
    ed.destroy();
    parent.remove();
  }
  document.body.replaceChildren();
});

function editor(doc: string, mode: "source" | "live_preview") {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const move = vi.fn(async (_request: MoveRequest) => null);
  const sync = vi.fn(async (_request: SyncRequest) => null);
  const turn = vi.fn(async (_request: { text: string }) => null);
  const notes = async () => [{ id: "Progetto.md", title: "Progetto" }];
  const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "Nota.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenWikilinkBeside: () => {},
    onOpenPath: () => {},
    onPeekLink: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
    moveBlock: { notes, headings: async () => [], move },
    syncBlock: { notes, source: async () => "", sync, giveId: async () => null },
    tableSheet: { turn },
  });
  mounted.push({ ed, parent });
  ed.buffer.setDoc(doc);
  ed.setMode(mode);
  return { ed, parent, view: EditorView.findFromDOM(parent)!, move, sync, turn };
}

/// Risponde alle domande con Invio finché la finestra c'è.
async function answer(done: () => boolean): Promise<void> {
  await vi.waitFor(() => {
    const dialog = document.querySelector<HTMLElement>("[role=dialog]");
    const form = dialog?.querySelector("form");
    const row = dialog?.querySelector<HTMLElement>("[role=option]");
    if (form) form.requestSubmit();
    else if (row) row.click();
    expect(done()).toBe(true);
  }, { timeout: 4000, interval: 20 });
}

describe("i gesti del blocco dalla palette", () => {
  it.each(["source", "live_preview"] as const)("«Sposta in…» prende il blocco del cursore (%s)", async (mode) => {
    const { ed, view, move } = editor("Uno\n\nPerché due\n\nTre\n", mode);
    view.dispatch({ selection: { anchor: 8 } });
    expect(ed.editorActions!.run(BLOCK_MOVE_ACTION)).toBe(true);
    await answer(() => move.mock.calls.length > 0);
    expect(move.mock.calls[0]![0]).toMatchObject({ doc: "Nota.md", at: [5, 16], text: "Perché due", to: "Progetto.md" });
  });

  it("«Blocco sincronizzato…» manda lo stesso blocco all'altra nota", async () => {
    const { ed, view, sync } = editor("Uno\n\nDue\n", "live_preview");
    view.dispatch({ selection: { anchor: 6 } });
    expect(ed.editorActions!.run(BLOCK_SYNC_ACTION)).toBe(true);
    await answer(() => sync.mock.calls.length > 0);
    expect(sync.mock.calls[0]![0]).toEqual({ doc: "Nota.md", at: [5, 8], text: "Due", to: "Progetto.md" });
  });

  it("senza un blocco sotto il cursore, o sulle proprietà, non apre niente", () => {
    const { ed, view } = editor("---\na: 1\n---\n\n\n\nUno\n", "source");
    for (const anchor of [5, 14]) {
      view.dispatch({ selection: { anchor } });
      expect(ed.editorActions!.run(BLOCK_MOVE_ACTION)).toBe(false);
      expect(ed.editorActions!.run(BLOCK_SYNC_ACTION)).toBe(false);
    }
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("con una cella attiva prende la tabella, non il blocco dove era rimasto il cursore", async () => {
    const table = "| a | b |\n| - | - |\n| 1 | 2 |";
    const { ed, parent, view, move, turn } = editor(`Uno\n\n${table}\n`, "live_preview");
    view.dispatch({ selection: { anchor: 1 } });
    const cell = await vi.waitFor(() => {
      const found = parent.querySelector<HTMLElement>(".tb-grid");
      expect(found).not.toBeNull();
      return found!;
    });
    cell.focus();
    cell.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(ed.editorActions!.run(BLOCK_MOVE_ACTION)).toBe(true);
    await answer(() => move.mock.calls.length > 0);
    expect(move.mock.calls[0]![0]).toMatchObject({ at: [5, 5 + table.length], text: table });
    expect(ed.editorActions!.run(TABLE_SHEET_ACTION)).toBe(true);
    await vi.waitFor(() => expect(turn.mock.calls[0]?.[0]).toMatchObject({ text: table }));
  });
});
