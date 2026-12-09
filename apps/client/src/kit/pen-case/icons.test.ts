// Le figure dell'astuccio convivono con quelle della barra fluttuante: la barra ne registra per
// sempre alcune uguali (`cursor`, `undo`, …), e l'astuccio montato dopo non deve lanciare.
import { describe, expect, it } from "vitest";
import { ensureFloatingBarIcons } from "../floating-bar/icons";
import { icon } from "../../ui/icons";
import { usePenCaseIcons } from "./icons";

describe("le figure dell'astuccio", () => {
  it("si montano anche dopo la barra fluttuante, e lasciano le sue al loro posto", () => {
    ensureFloatingBarIcons();
    const cursore = icon("cursor");
    expect(cursore).not.toBe("");
    const release = usePenCaseIcons();
    expect(icon("dock-left")).not.toBe("");
    release();
    expect(icon("dock-left")).toBe("");
    expect(icon("cursor")).toBe(cursore);
  });
});
