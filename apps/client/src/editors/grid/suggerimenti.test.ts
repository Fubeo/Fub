import { describe, expect, it } from "vitest";
import { gridStatusHint } from "./suggerimenti";

describe("editors/grid/suggerimenti (Piano 7 T42)", () => {
  it("restituisce i suggerimenti giusti per Visualizzazione, formula, modifica cella e pronto", () => {
    expect(gridStatusHint({ viewing: true, editing: false, draftText: "" })).toContain("Ctrl + rotella");
    expect(gridStatusHint({ viewing: false, editing: true, draftText: "=SUM(" })).toContain("F4");
    expect(gridStatusHint({ viewing: false, editing: true, draftText: "ciao" })).toContain("Tab");
    expect(gridStatusHint({ viewing: false, editing: false, draftText: "" })).toContain("F2");
  });
});
