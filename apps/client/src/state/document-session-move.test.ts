// Le sessioni aperte davanti a uno spostamento di molte note (IMP-3804): un
// comando solo sposta i file, e le sessioni restano ferme finché non torna;
// poi chi è arrivato segue il path nuovo e chi è rimasto riprende dov'era.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentSessionCollection, type DocumentSessionApi } from "./document-session";
import { fakeApi } from "./document-session-test-support";

describe("le sessioni aperte e uno spostamento di molte note", () => {
  let api: DocumentSessionApi;

  beforeEach(() => {
    api = fakeApi();
    vi.stubGlobal("setTimeout", vi.fn(() => 1));
    vi.stubGlobal("clearTimeout", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("restano sospese per tutto il comando, poi seguono il path nuovo o riprendono dov'erano", async () => {
    const sessions = new DocumentSessionCollection(api);
    await sessions.read("a.md");
    await sessions.read("b.md");
    const [a, b] = [sessions.get("a.md"), sessions.get("b.md")];
    const during: boolean[] = [];

    const outcomes = await sessions.renameManyKeepingBuffers(
      [["a.md", "X/a.md"], ["b.md", "X/b.md"]],
      async () => {
        // Nessun salvataggio automatico può cadere sul path vecchio mentre il
        // comando sposta i file.
        during.push(!!sessions.inspect("a.md")?.suspended, !!sessions.inspect("b.md")?.suspended);
        return ["b.md"];
      },
    );

    expect(during).toEqual([true, true]);
    expect(outcomes).toEqual([{ kind: "renamed", from: "a.md", to: "X/a.md" }, null]);
    expect(sessions.get("X/a.md")).toBe(a);
    expect(sessions.get("a.md")).toBeUndefined();
    // Quella rimasta indietro è ancora sua, al suo posto, e riprende.
    expect(sessions.get("b.md")).toBe(b);
    expect(sessions.inspect("b.md")?.suspended).toBe(false);
  });

  it("un comando che fallisce lascia ogni sessione dov'era, e riprende", async () => {
    const sessions = new DocumentSessionCollection(api);
    await sessions.read("a.md");
    const a = sessions.get("a.md");

    await expect(
      sessions.renameManyKeepingBuffers([["a.md", "X/a.md"]], async () => {
        throw new Error("il vault non risponde");
      }),
    ).rejects.toThrow("il vault non risponde");

    expect(sessions.get("a.md")).toBe(a);
    expect(sessions.inspect("a.md")?.suspended).toBe(false);
  });
});
