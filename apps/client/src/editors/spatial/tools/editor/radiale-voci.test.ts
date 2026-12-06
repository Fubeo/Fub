import { describe, expect, it } from "vitest";
import {
  createDefaultRadialState,
  DEFAULT_RADIAL_SLOTS,
  placeInRadialSlot,
  radialStateOf,
  toggleRadialPin,
} from "./radiale-voci";

describe("tools/editor/radiale-voci (Piano 8 T18)", () => {
  it("fornisce le caselle di serie per Semplice e Completo e ripulisce valori rotti", () => {
    const def = createDefaultRadialState();
    expect(def.slots).toEqual(DEFAULT_RADIAL_SLOTS);
    expect(radialStateOf(null).slots).toEqual(DEFAULT_RADIAL_SLOTS);
    expect(radialStateOf({ slots: { simple: { tools: ["only-one"] } }, pins: { simple: { t0: "yes", bad: true } } })).toEqual({
      ...def,
      pins: { simple: {}, full: {} },
    });
  });

  it("inserisce nella casella meno usata non fissata, rispetta le puntine e segnala quando tutte e tre sono fissate", () => {
    let st = createDefaultRadialState();
    // Usa rect (t0) e pen (t1): highlighter (t2) resta la meno usata (0).
    st = placeInRadialSlot(st, "simple", "t", "rect").state;
    st = placeInRadialSlot(st, "simple", "t", "pen").state;
    const r1 = placeInRadialSlot(st, "simple", "t", "ellipse");
    expect(r1.placed).toBe(true);
    expect(r1.state.slots.simple.tools).toEqual(["rect", "pen", "ellipse"]);
    // Lo spazio Completo non è stato toccato.
    expect(r1.state.slots.full.tools).toEqual(DEFAULT_RADIAL_SLOTS.full.tools);

    // Fissa t0, t1, t2: uno strumento nuovo non entra e segnala allPinned.
    st = toggleRadialPin(r1.state, "simple", "t0");
    st = toggleRadialPin(st, "simple", "t1");
    st = toggleRadialPin(st, "simple", "t2");
    const blocked = placeInRadialSlot(st, "simple", "t", "star");
    expect(blocked.placed).toBe(false);
    expect(blocked.allPinned).toBe(true);
    expect(blocked.state.slots.simple.tools).toEqual(["rect", "pen", "ellipse"]);

    // Sblocca t1: star entra in t1.
    st = toggleRadialPin(st, "simple", "t1");
    const r2 = placeInRadialSlot(st, "simple", "t", "star");
    expect(r2.placed).toBe(true);
    expect(r2.state.slots.simple.tools).toEqual(["rect", "star", "ellipse"]);
  });
});
