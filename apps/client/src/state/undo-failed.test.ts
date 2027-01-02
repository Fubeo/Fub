import { describe, expect, it } from "vitest";
import type { UndoStep } from "../host/contract";
import { undoFailed } from "./undo-failed";

const edit = (doc: string): UndoStep => ({ kind: "edit", value: { doc, edit: {} as never } });
const command = (name: string, args: unknown): UndoStep => ({ kind: "command", command: name, args });
const said = (...steps: UndoStep[]) => undoFailed("trash.undo_failed", { steps }, new Error("disco pieno"));

describe("un «Annulla» che non riesce", () => {
  it("dice il nome del solo documento che tocca, come lo conosce chi legge", () => {
    const named = "Il ripristino di «Spesa» non è riuscito: disco pieno";
    expect(said(edit("Casa/Spesa.md"))).toBe(named);
    expect(said(edit("Casa/Spesa.md"), edit("Casa/Spesa.md"))).toBe(named);
    expect(said(command("note.rename", { doc: "Casa/Spesa.md", to: "Liste/Spesa vecchia.md" }))).toBe(named);
    // Dal cestino torna col nome che aveva, non con quello della voce.
    expect(said(command("trash.restore", { entry: "1733-Spesa.md", to: "Casa/Spesa.md" }))).toBe(named);
    expect(undoFailed("commands.undo_failed", { steps: [edit("Casa/Spesa.md")] }, new Error("disco pieno")))
      .toBe("L'annullamento su «Spesa» non è riuscito: disco pieno");
  });

  it("non nomina nessuno se i documenti sono più d'uno, o se un passo non ne dice", () => {
    const plain = "Il ripristino non è riuscito: disco pieno";
    expect(said(edit("Spesa.md"), edit("Lista.md"))).toBe(plain);
    expect(said(edit("Spesa.md"), command("altro", { key: "x" }))).toBe(plain);
    expect(said(command("altro", null))).toBe(plain);
    expect(said()).toBe(plain);
    expect(undoFailed("trash.undo_failed", null, new Error("disco pieno"))).toBe(plain);
  });

  it("prende il nome da chi lo sa meglio dei passi", () => {
    expect(undoFailed("trash.undo_failed", { steps: [] }, new Error("disco pieno"), "v1.2"))
      .toBe("Il ripristino di «v1.2» non è riuscito: disco pieno");
  });
});
