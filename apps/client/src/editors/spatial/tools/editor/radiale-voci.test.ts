import { describe, expect, it } from "vitest";
import {
  createDefaultRadialState,
  DEFAULT_RADIAL_SLOTS,
  placeInRadialSlot,
  radialStateOf,
  toggleRadialPin,
  syncRadialSlots,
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

describe("syncRadialSlots (svrSync all'apertura)", () => {
  it("lo strumento e il colore che ci sono già non cambiano niente, e aprire non conta un uso", () => {
    const def = createDefaultRadialState();
    const out = syncRadialSlots(def, "simple", "pen", "#000000");
    expect(out.changed).toBe(false);
    expect(out.state).toBe(def);
    expect(out.toolLeftOut || out.colorLeftOut).toBe(false);
  });

  it("uno nuovo entra nella casella usata meno di recente, senza contare un uso", () => {
    const def = createDefaultRadialState();
    // Il rettangolo scelto dal menu: la penna è la meno usata di recente.
    const used = placeInRadialSlot(def, "simple", "t", "rect").state;
    const out = syncRadialSlots(used, "simple", "eraser", "#cc79a7");
    expect(out.changed).toBe(true);
    expect(out.state.slots.simple.tools).toEqual(["rect", "eraser", "highlighter"]);
    expect(out.state.slots.simple.colors).toEqual(["#cc79a7", "#d55e00", "#0072b2"]);
    expect(out.state.used).toEqual(used.used);
    expect(out.state.tick).toBe(used.tick);
    // L'altro spazio non si tocca.
    expect(out.state.slots.full).toEqual(def.slots.full);
  });

  it("con le tre caselle fissate resta fuori, e lo dice; null non entra", () => {
    const def = createDefaultRadialState();
    const pinned = { ...def, pins: { ...def.pins, simple: { t0: true, t1: true, t2: true } } };
    const out = syncRadialSlots(pinned, "simple", "eraser", null);
    expect(out.toolLeftOut).toBe(true);
    expect(out.colorLeftOut).toBe(false);
    expect(out.changed).toBe(false);
    expect(out.state.slots.simple.tools).toEqual(["rect", "pen", "highlighter"]);
  });
});
