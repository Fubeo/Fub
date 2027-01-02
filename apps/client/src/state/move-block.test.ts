// «Sposta in…» dal lato del client: ciò che si legge prima di scegliere.
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const pending = vi.hoisted(() => ({ value: [] as string[] }));
vi.mock("./document-session", () => ({
  flushPendingSave: vi.fn(async () => {
    calls.push("salva");
    return pending.value;
  }),
}));
vi.mock("./vault", () => ({ refreshDocuments: vi.fn(), undoLastOperation: vi.fn() }));
vi.mock("../host/query", () => ({
  WITHOUT_PAGE: {},
  vaultEntries: vi.fn(),
  documentOutline: vi.fn(async (doc: string) => {
    calls.push(`titoli di ${doc}`);
    return [{ slug: "idee", text: "Idee", level: 2, span: { start: 10, end: 17 } }];
  }),
}));

import { moveHeadings } from "./move-block";

beforeEach(() => {
  calls.length = 0;
  pending.value = [];
});

describe("i titoli dove spostare un blocco", () => {
  it("si leggono dopo aver messo in salvo il testo non salvato", async () => {
    expect(await moveHeadings("Progetto.md")).toEqual([{ slug: "idee", text: "Idee", level: 2, start: 10 }]);
    expect(calls).toEqual(["salva", "titoli di Progetto.md"]);
  });

  it("una nota che non si salva non toglie la scelta: lo dice lo spostamento", async () => {
    pending.value = ["Altra.md"];
    expect(await moveHeadings("Progetto.md")).toHaveLength(1);
  });
});
