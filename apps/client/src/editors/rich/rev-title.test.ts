// @vitest-environment happy-dom
//
// Il suggerimento di una revisione tracciata dice l'ora nella lingua di Fub,
// non in quella del sistema (UX-4803): «18:46» in italiano, «6:46 PM» in
// inglese, qualunque sia la lingua del processo.
import { afterEach, describe, expect, it, vi } from "vitest";
import { revTitle } from "./schema";

const setLanguage = (language: string) => vi.stubGlobal("navigator", { language });

afterEach(() => vi.unstubAllGlobals());

describe("l'ora di una revisione", () => {
  const rev = { by: "Ada", at: new Date(2026, 10, 19, 18, 46).toISOString() };

  it("in italiano è sulle 24 ore", () => {
    setLanguage("it");
    const title = revTitle("ins", rev);
    expect(title).toContain("Inserito da Ada");
    expect(title).toContain("18:46");
    expect(title).not.toMatch(/PM/);
  });

  it("in inglese americano è sulle 12 ore", () => {
    setLanguage("en-US");
    const title = revTitle("del", rev);
    expect(title).toContain("Ada");
    expect(title).toMatch(/6:46(:00)?\s?PM/);
  });
});
