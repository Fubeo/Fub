// La nota con una tabella montata per davvero: la sessione del documento e una
// o due superfici dell'editor attaccate a lei, per provare ciò che si scrive
// nella cella aperta.
import { expect, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { DocumentSessionCollection, type DocumentSessionApi } from "../../../../state/document-session";
import type { DocumentSource } from "../../../../host/contract";
import { mountMarkdownSurface, type MarkdownSurface } from "./surface";

export const NOTE = "Paragrafo.\n\n| A | B |\n| --- | --- |\n|  |  |\n";
export const ID = "notes/tabella.md";

function fakeApi(text: string) {
  const disk = { text, revision: "rev-1" };
  const api: DocumentSessionApi = {
    readDocument: vi.fn(async (): Promise<DocumentSource> => ({ ...disk, format_id: "markdown", source_kind: "text", text_kind: "source" })),
    openDocument: vi.fn((id: string) => api.readDocument(id)),
    writeDocument: vi.fn(async () => "rev-2"),
    resourceWrite: vi.fn(async () => ({ revision: "rev-byte" })),
    saveDraft: vi.fn(async () => {}),
    discardDraft: vi.fn(async () => {}),
    documentClosed: vi.fn(async () => {}),
  };
  return { api, disk };
}

const mounted: { ed: MarkdownSurface; parent: HTMLElement }[] = [];

export function unmountAll(): void {
  for (const { ed, parent } of mounted.splice(0)) {
    ed.destroy();
    parent.remove();
  }
}

/// Un riquadro sulla nota `ID` di `sessions`, attaccato alla sua sessione.
export function openPane(sessions: DocumentSessionCollection, paneId: string) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const ed = mountMarkdownSurface({ paneId, documentId: ID, parent }, {
    onChange: (change) => {
      expect(sessions.acceptSurfaceChange(ID, paneId, change)).toEqual({ kind: "accepted" });
    },
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenPath: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  mounted.push({ ed, parent });
  ed.buffer.setDoc(sessions.text(ID)!);
  sessions.attachSurface(ID, {
    id: paneId,
    sync: (update) => ed.buffer.syncDoc(update.kind === "operation" ? { text: update.text, operation: update.operation } : update.text),
  });
  const view = EditorView.findFromDOM(parent)!;
  const grid = parent.querySelector<HTMLElement>(".tb-grid")!;
  return { ed, parent, view, grid };
}

export async function setup(note = NOTE) {
  const { api, disk } = fakeApi(note);
  const sessions = new DocumentSessionCollection(api);
  await sessions.read(ID);
  return { api, disk, sessions, ...openPane(sessions, "riquadro") };
}

export function press(target: HTMLElement, key: string): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/// Una lettera scritta nel campo della cella, come la scrive il browser.
export function typeInto(input: HTMLInputElement, text: string): void {
  for (const char of text) {
    input.value += char;
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new InputEvent("input", { inputType: "insertText", data: char, bubbles: true }));
  }
}

export function cellInput(parent: HTMLElement): HTMLInputElement {
  const input = parent.querySelector<HTMLInputElement>(".tb-input");
  if (!input) throw new Error("nessuna cella aperta");
  return input;
}
