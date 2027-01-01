import { expect, it, vi } from "vitest";
import parole from "./settings-motore.generated.json";
import { parola } from "./settings-motore-corpo";

it("le parole del motore seguono un inglese col paese nel codice", () => {
  const [chiave, voce] = Object.entries(parole.testi).find(([, v]) => v.it !== v.en)!;
  const lingua = vi.spyOn(navigator, "language", "get");
  try {
    lingua.mockReturnValue("en-US");
    expect(parola(chiave)).toBe(voce.en);
    lingua.mockReturnValue("it-IT");
    expect(parola(chiave)).toBe(voce.it);
  } finally {
    lingua.mockRestore();
  }
});
