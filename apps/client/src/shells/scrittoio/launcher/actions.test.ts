// Le azioni di una nota nel lanciatore (Tab), e il comando che parte a
// lanciatore chiuso: le regole di `actions.ts`, senza la superficie.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandEntry } from "../../../ui/commands";
import type { Reading } from "./model";
import type { Row } from "./sources";

const world = vi.hoisted(() => ({
  log: [] as string[],
  commands: [] as { id: string; binding: string | null; title: string }[],
  pinned: [] as string[],
}));

vi.mock("../../../i18n/strings", () => ({
  t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
}));
vi.mock("../../../state/store", () => ({ state: { meta: { pinned: world.pinned } } }));
vi.mock("../../../state/note-cards", () => ({ isNoteDoc: (doc: string) => doc.endsWith(".md") }));
vi.mock("../../../state/document-controller", () => ({
  copyNoteLinks: async (docs: string[]) => world.log.push(`copy links ${docs.join(",")}`),
  focusEditor: () => world.log.push("focus editor"),
  openDocument: async (doc: string, options?: { gesture?: boolean }) => (world.log.push(`open ${doc}${options?.gesture ? "" : " senza gesto"}`), true),
  openDocumentAside: async (doc: string) => world.log.push(`aside ${doc}`),
  peekDocument: async (doc: string) => world.log.push(`peek ${doc}`),
  reveal: async () => {},
}));
vi.mock("../../../state/layout", () => ({ layout: { focus: "p0" }, split: () => null, closePane: () => {} }));
vi.mock("../../../state/organization", () => ({
  setPinned: async (doc: string, pinned: boolean) => world.log.push(`pin ${doc} ${pinned}`),
}));
vi.mock("../../../state/palette-host", () => ({ paletteHost: {} }));
vi.mock("../../../state/people", () => ({ createPerson: async () => null }));
vi.mock("../../../state/recent", () => ({ rememberSearch: () => {} }));
vi.mock("../../../state/search-port", () => ({ searchFor: () => null }));
vi.mock("../../../state/vault", () => ({ createNote: async () => null }));
vi.mock("../../../host/query", () => ({ notesByName: async () => [] }));
vi.mock("../../../panels/explorer-rows", () => ({
  pickMoveFolders: async (docs: string[]) => {
    world.log.push(`move ${docs.join(",")}`);
    return true;
  },
}));
vi.mock("../../../ui/commands", () => ({
  allCommands: () => world.commands,
  readBinding: (binding: string | null | undefined) => (binding ? binding.replace("Mod-", "Ctrl ").replaceAll("-", " ").replace("Enter", "↵") : ""),
}));
vi.mock("../../../ui/notify", () => ({
  notify: (text: string, tone: string) => world.log.push(`notify ${tone} ${text}`),
}));
vi.mock("../../../state/command-memory", () => ({
  rememberCommand: (id: string) => world.log.push(`remember command ${id}`),
}));
vi.mock("../../../ui/palette", () => ({
  startCommand: (entry: { id: string }, _host: unknown, prefill?: { doc?: string }) =>
    world.log.push(`start ${entry.id}${prefill?.doc ? ` ${prefill.doc}` : ""}`),
}));

import { actionRows, runAction, step } from "./actions";

const titles = (rows: Row[]): string[] => rows.map((row) => (row.kind === "action" ? `${row.title}|${row.keys ?? ""}` : row.kind));

beforeEach(() => {
  world.log.length = 0;
  world.commands = [{ id: "note.rename", binding: "Mod-Shift-R", title: "Rinomina" }];
  world.pinned.length = 0;
});

describe("le azioni di una nota (Tab)", () => {
  it("Rinomina e Sposta in… sono due voci, come nel prototipo; Rinomina col suo tasto", () => {
    expect(titles(actionRows("Guida/Uno.md"))).toEqual([
      "launcher.action.open|↵",
      "launcher.action.split|Ctrl ↵",
      "launcher.action.peek|Alt ↵",
      "launcher.action.rename|Ctrl Shift R",
      "launcher.action.move|",
      "launcher.action.copy_link|",
      "launcher.action.pin|",
    ]);
  });

  it("Sposta in… apre il selettore delle cartelle per quella nota, e non rinomina", async () => {
    await runAction("move", "Guida/Uno.md");
    expect(world.log).toEqual(["move Guida/Uno.md"]);
  });

  it("Rinomina avvia il comando del kernel con la nota già scritta", async () => {
    await runAction("rename", "Guida/Uno.md");
    expect(world.log).toEqual(["start note.rename Guida/Uno.md"]);
  });

  it("senza il comando di rinominare lo dice, e non sposta niente", async () => {
    world.commands = [];
    await runAction("rename", "Guida/Uno.md");
    expect(world.log).toEqual(['notify info launcher.action.unavailable']);
  });
});

describe("un comando scelto", () => {
  it("«Nuova nota» parte dopo che il lanciatore si è chiuso: la domanda del tipo che apre ha il fuoco", () => {
    const entry = { id: "shell.note.new", title: "Nuova nota", binding: "Mod-N", run: () => {} } as unknown as CommandEntry;
    const asked = { mode: "commands", text: "nuova nota" } as unknown as Reading;
    const chosen = step({ kind: "command", key: "c:1", entry }, "here", asked);
    // «run»: il lanciatore si chiude e restituisce il fuoco, poi il comando parte.
    expect(chosen.kind).toBe("run");
    expect(world.log).toEqual([]);
    if (chosen.kind === "run") void chosen.run();
    expect(world.log).toEqual(["remember command shell.note.new", "start shell.note.new"]);
  });

  it("Ctrl↵ nel lanciatore chiama openDocumentAside (T15)", async () => {
    await runAction("split", "Guida/Uno.md");
    expect(world.log).toEqual(["aside Guida/Uno.md"]);
  });
});
