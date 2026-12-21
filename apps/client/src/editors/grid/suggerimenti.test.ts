import { describe, expect, it } from "vitest";
import { GRID_HINTS, gridHints } from "./suggerimenti";

const keysOf = (state: Parameters<typeof gridHints>[0]) =>
  gridHints(state).items.flatMap((item) => ("keys" in item ? item.keys : [item.command]));

describe("i suggerimenti dei tasti del foglio", () => {
  it("danno i quattro contesti del simulatore, coi soli tasti che il foglio esegue", () => {
    expect(gridHints({ viewing: true, editing: false, draft: "" }).id).toBe(GRID_HINTS.view);
    expect(keysOf({ viewing: true, editing: true, draft: "=A1" })).toEqual(["Mod-f", "Mod"]);
    expect(keysOf({ viewing: false, editing: false, draft: "" })).toEqual(["F2", "=", "Alt-=", "Mod-f"]);
    expect(keysOf({ viewing: false, editing: true, draft: "ciao" })).toEqual(["Enter", "Tab", "Escape"]);
    expect(keysOf({ viewing: false, editing: true, draft: "=SOMMA(" })).toEqual(["F4", "Enter", "Escape"]);
    expect(gridHints({ viewing: false, editing: true, draft: "=SOMMA(" }).id).toBe(GRID_HINTS.formula);
    for (const item of gridHints({ viewing: false, editing: false, draft: "" }).items) expect(item.say).not.toBe("");
  });
});
