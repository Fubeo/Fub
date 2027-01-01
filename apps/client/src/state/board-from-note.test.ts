import { beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => ({
  announced: [] as string[],
  withdrawn: [] as string[],
  undo: null as (() => void) | null,
  invoke: vi.fn(),
}));
vi.mock("../host/ipc", () => ({ api: { invokeCommand: seen.invoke } }));
vi.mock("./document-session", () => ({
  flushPendingSave: async () => [],
  expectDocumentWrite: (doc: string) => {
    seen.announced.push(doc);
    return () => seen.withdrawn.push(doc);
  },
}));
vi.mock("./store", () => ({ openVaultRoot: () => "/vault", vaultVisit: () => 1 }));
vi.mock("./vault", () => ({ refreshDocuments: () => {}, undoLastOperation: async () => {} }));
vi.mock("../ui/notify", () => ({
  notify: (_text: string, _tone: string, action?: { run: () => void }) => { seen.undo = action?.run ?? null; },
}));

import { carryToBoard } from "./board-from-note";
import type { BoardRequest } from "../editors/text/profiles/markdown/blocks/to-board";

const request: BoardRequest = { doc: "Nota.md", at: [0, 3], text: "uno", to: "Idee.canvas", keep: false };
const done = (effect: unknown = { kind: "done" }) => ({ effect, notify: "Fatto", undo: { id: "1" } });

describe("«Porta su una lavagna»: le scritture annunciate", () => {
  beforeEach(() => {
    seen.announced.length = 0;
    seen.withdrawn.length = 0;
    seen.undo = null;
    seen.invoke.mockReset().mockResolvedValue(done());
  });

  it("i blocchi spostati scrivono la nota e la lavagna, anche annullando", async () => {
    expect(await carryToBoard(request, async () => {})).toBeNull();
    expect(seen.announced).toEqual(["Nota.md", "Idee.canvas"]);
    seen.undo!();
    expect(seen.announced).toEqual(["Nota.md", "Idee.canvas", "Nota.md", "Idee.canvas"]);
  });

  it("i blocchi copiati non annunciano la nota, che resta com'è", async () => {
    expect(await carryToBoard({ ...request, keep: true }, async () => {})).toBeNull();
    seen.undo!();
    expect(seen.announced).toEqual(["Idee.canvas", "Idee.canvas"]);
  });

  it("copiati su una lavagna nuova annunciano solo l'annulla, che la toglie", async () => {
    seen.invoke.mockResolvedValue(done({ kind: "navigate", doc: "Nuova.canvas" }));
    const beside = vi.fn(async () => {});
    expect(await carryToBoard({ ...request, to: null, keep: true }, beside)).toBeNull();
    expect(beside).toHaveBeenCalledWith("Nuova.canvas");
    expect(seen.announced).toEqual([]);
    seen.undo!();
    expect(seen.announced).toEqual(["Nuova.canvas"]);
  });

  it("un comando rifiutato ritira gli annunci", async () => {
    seen.invoke.mockRejectedValue(new Error("no"));
    expect(await carryToBoard(request, async () => {})).not.toBeNull();
    expect(seen.withdrawn).toEqual(["Nota.md", "Idee.canvas"]);
  });
});
