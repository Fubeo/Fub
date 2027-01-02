import { beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => ({
  undo: null as (() => void) | null,
  invoke: vi.fn(),
  undone: vi.fn(async () => {}),
}));
vi.mock("../host/ipc", () => ({ api: { invokeCommand: seen.invoke } }));
vi.mock("./document-session", () => ({
  flushPendingSave: async () => [],
}));
vi.mock("./store", () => ({ openVaultRoot: () => "/vault", vaultVisit: () => 1 }));
vi.mock("./vault", () => ({ refreshDocuments: () => {}, undoLastOperation: seen.undone }));
vi.mock("../ui/notify", () => ({
  notify: (_text: string, _tone: string, action?: { run: () => void }) => { seen.undo = action?.run ?? null; },
}));

import { carryToBoard } from "./board-from-note";
import type { BoardRequest } from "../editors/text/profiles/markdown/blocks/to-board";

const request: BoardRequest = { doc: "Nota.md", at: [0, 3], text: "uno", to: "Idee.canvas", keep: false };
const done = (effect: unknown = { kind: "done" }) => ({ effect, notify: "Fatto", undo: { id: "1" } });

describe("«Porta su una lavagna»", () => {
  beforeEach(() => {
    seen.undo = null;
    seen.undone.mockClear();
    seen.invoke.mockReset().mockResolvedValue(done());
  });

  it("porta i blocchi sulla lavagna scelta e offre di annullare quel passo", async () => {
    const beside = vi.fn(async () => {});
    expect(await carryToBoard(request, beside)).toBeNull();
    expect(beside).not.toHaveBeenCalled();
    seen.undo!();
    expect(seen.undone).toHaveBeenCalledWith(1, { id: "1" });
  });

  it("una lavagna nuova si apre accanto alla nota", async () => {
    seen.invoke.mockResolvedValue(done({ kind: "navigate", doc: "Nuova.canvas" }));
    const beside = vi.fn(async () => {});
    expect(await carryToBoard({ ...request, to: null, keep: true }, beside)).toBeNull();
    expect(beside).toHaveBeenCalledWith("Nuova.canvas");
  });

  it("un comando rifiutato dice perché, e non offre di annullare", async () => {
    seen.invoke.mockRejectedValue(new Error("no"));
    expect(await carryToBoard(request, async () => {})).toContain("no");
    expect(seen.undo).toBeNull();
  });
});
