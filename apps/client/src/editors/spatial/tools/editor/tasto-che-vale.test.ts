// @vitest-environment happy-dom
// Il tasto mostrato è quello che fa partire il comando: col motore quello di
// VectorCraft, senza quello di Fub, e nessuno se nessun tasto lo fa.
import { describe, expect, it } from "vitest";
import type { EditorContext } from "./context";
import { ariaTasto, suggerimento, tastiDelMotore, tastoCheVale } from "./tasto-che-vale";

type Banco = Pick<EditorContext, "completoMotore">;
const motore = (conMotore: boolean): Banco =>
  ({
    completoMotore: () => ({
      conMotore: () => conMotore,
      tasto: (id: string) => (id === "object.lock" ? { tasto: "Mod-2", scritta: "Ctrl+2" } : null),
      scritta: (tasto: string) => `<${tasto}>`,
    }),
  }) as unknown as Banco;
const SENZA = { completoMotore: () => null } as unknown as Banco;

describe("il tasto che vale adesso", () => {
  it("senza motore, o col motore non ancora arrivato, è quello di Fub", () => {
    for (const ctx of [SENZA, motore(false)]) {
      expect(tastiDelMotore(ctx)).toBe(false);
      expect(tastoCheVale(ctx, "Mod-Shift-l", "object.lock")?.tasto).toBe("Mod-Shift-l");
      expect(tastoCheVale(ctx, "?")).toEqual({ tasto: "?", scritta: "?" });
    }
  });

  it("col motore è quello del comando del motore, e senza un tasto suo non c'è", () => {
    const ctx = motore(true);
    expect(suggerimento(ctx, "Mod-Shift-l", "object.lock")).toEqual({ hint: "Ctrl+2" });
    expect(suggerimento(ctx, "Mod-d", "edit.duplicate")).toEqual({});
  });

  it("col motore Annulla resta dov'è, la vista cambia tasto e le lettere di Fub tacciono", () => {
    const ctx = motore(true);
    expect(tastoCheVale(ctx, "Mod-z")).toEqual({ tasto: "Mod-z", scritta: "<Mod-z>" });
    expect(tastoCheVale(ctx, "Mod-0")?.tasto).toBe("Mod-1");
    expect(tastoCheVale(ctx, "Mod-/")?.tasto).toBe("Mod-Shift-/");
    for (const spento of ["?", "4", "5", "[ ]", "Shift-2", "F2", "Mod-k", "Mod-i"]) expect(tastoCheVale(ctx, spento), spento).toBeNull();
  });

  it("i lettori di schermo leggono lo stesso tasto, e nessuno quando non c'è", () => {
    const control = document.createElement("button");
    ariaTasto(SENZA, control, "Shift-1");
    expect(control.getAttribute("aria-keyshortcuts")).toBe("Shift+1");
    ariaTasto(SENZA, control, "F2");
    expect(control.getAttribute("aria-keyshortcuts")).toBe("F2");
    ariaTasto(motore(true), control, "Mod-Shift-l", "object.lock");
    expect(control.getAttribute("aria-keyshortcuts")).toBe("Control+2");
    ariaTasto(motore(true), control, "Mod-k");
    expect(control.hasAttribute("aria-keyshortcuts")).toBe(false);
  });
});
