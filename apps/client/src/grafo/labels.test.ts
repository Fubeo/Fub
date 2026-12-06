import { describe, expect, it } from "vitest";
import {
  createLabelMemory,
  LAB_GRACE,
  LAB_MOVE,
  LAB_WAIT,
  LAB_WAIT_NEAR,
  placeLabels,
  tickLabels,
  type LabelInput,
  type LabelNodeMeta,
} from "./labels";

const measure = (text: string) => text.length * 7;

function makeInput(overrides: Partial<LabelInput> = {}): LabelInput {
  const n = overrides.n ?? 2;
  const meta: readonly LabelNodeMeta[] =
    overrides.meta ??
    Array.from({ length: n }, (_, i) => ({
      title: `Nota ${i}`,
      deg: 6,
      kind: "note",
      id: `n${i}.md`,
    }));
  return {
    n,
    sx: overrides.sx ?? Array.from({ length: n }, (_, i) => 200 + i * 160),
    sy: overrides.sy ?? Array.from({ length: n }, () => 200),
    rr: overrides.rr ?? Array.from({ length: n }, () => 8),
    a: overrides.a ?? Array.from({ length: n }, () => 1),
    meta,
    neighborsOf: overrides.neighborsOf,
    match: overrides.match ?? null,
    cen: overrides.cen ?? -1,
    seed: overrides.seed ?? null,
    pathSet: overrides.pathSet ?? null,
    pathEnds: overrides.pathEnds ?? null,
    k: overrides.k ?? 1.1,
    rest: overrides.rest ?? true,
    dt: overrides.dt ?? 100,
    busy: overrides.busy ?? false,
    labelDensity: overrides.labelDensity ?? 0.5,
    labelSize: overrides.labelSize ?? 1,
    sfumato: overrides.sfumato ?? false,
    W: overrides.W ?? 800,
    H: overrides.H ?? 600,
    fontFamily: "sans-serif",
  };
}

describe("grafo/labels", () => {
  it("un nome già acceso resta dov'è in moto se coperto per meno di LAB_MOVE", () => {
    const mem = createLabelMemory();
    mem.lab.set(0, { a: 1, on: true, was: true, side: 0, ps: 0, sb: 1, tier: 1, px: 12, tw: 42, bad: 0 });
    // Nodo 1 posizionato esattamente sopra il lato 0 (sotto) del nodo 0.
    const out = placeLabels(
      makeInput({ n: 2, sx: [200, 200], sy: [200, 218], rr: [8, 12], rest: false, dt: LAB_MOVE - 100 }),
      mem,
      measure,
    );
    const p0 = out.find((p) => p.i === 0);
    expect(p0?.side).toBe(0);
  });

  it("coperto per più di LAB_MOVE scivola su un lato libero; oltre LAB_GRACE esce se non forte", () => {
    const mem = createLabelMemory();
    mem.lab.set(0, { a: 1, on: true, was: true, side: 0, ps: 0, sb: 1, tier: 1, px: 12, tw: 42, bad: LAB_MOVE });
    const slid = placeLabels(
      makeInput({ n: 2, sx: [200, 200], sy: [200, 218], rr: [8, 12], rest: false, dt: 100 }),
      mem,
      measure,
    );
    expect(slid.find((p) => p.i === 0)?.side).not.toBe(0);

    // Circondato su tutti e 4 i lati per più di LAB_GRACE -> esce.
    const mem2 = createLabelMemory();
    mem2.lab.set(0, { a: 1, on: true, was: true, side: 0, ps: 0, sb: 1, tier: 1, px: 12, tw: 42, bad: LAB_GRACE });
    const gone = placeLabels(
      makeInput({
        n: 5,
        sx: [200, 200, 200, 230, 170],
        sy: [200, 218, 182, 200, 200],
        rr: [8, 20, 20, 20, 20],
        rest: false,
        dt: 100,
      }),
      mem2,
      measure,
    );
    expect(gone.find((p) => p.i === 0)).toBeUndefined();
  });

  it("un nome nuovo entra in moto solo dopo LAB_WAIT (o LAB_WAIT_NEAR se vicino al nodo acceso)", () => {
    const mem = createLabelMemory();
    const far1 = placeLabels(makeInput({ n: 1, rest: false, dt: LAB_WAIT - 100 }), mem, measure);
    expect(far1).toHaveLength(0);
    const far2 = placeLabels(makeInput({ n: 1, rest: false, dt: 150 }), mem, measure);
    expect(far2).toHaveLength(1);

    const memNear = createLabelMemory();
    const nearInput = makeInput({
      n: 2,
      cen: 0,
      neighborsOf: (i) => (i === 0 ? [1] : [0]),
      rest: false,
      dt: LAB_WAIT_NEAR - 50,
    });
    const n1 = placeLabels(nearInput, memNear, measure);
    expect(n1.some((p) => p.i === 1)).toBe(false);
    const n2 = placeLabels({ ...nearInput, dt: 100 }, memNear, measure);
    expect(n2.some((p) => p.i === 1)).toBe(true);
  });

  it("da fermo prova prima il suo lato e il nodo acceso c'è sempre", () => {
    const mem = createLabelMemory();
    mem.lab.set(0, { a: 1, on: true, was: true, side: 2, ps: 2, sb: 1, tier: 1, px: 12, tw: 42, bad: 0 });
    const out = placeLabels(makeInput({ n: 1, rest: true }), mem, measure);
    expect(out[0]?.side).toBe(2);

    const memStrong = createLabelMemory();
    const strong = placeLabels(
      makeInput({
        n: 5,
        cen: 0,
        sx: [200, 200, 200, 230, 170],
        sy: [200, 218, 182, 200, 200],
        rr: [8, 20, 20, 20, 20],
        rest: true,
      }),
      memStrong,
      measure,
    );
    expect(strong.some((p) => p.i === 0)).toBe(true);
  });

  it("rispetta il tetto di 320 candidati e con labelDensity 0 senza nodo acceso non mostra nomi", () => {
    const mem0 = createLabelMemory();
    const empty = placeLabels(makeInput({ n: 5, labelDensity: 0, cen: -1 }), mem0, measure);
    expect(empty).toHaveLength(0);

    const memMany = createLabelMemory();
    const n = 400;
    const out = placeLabels(
      makeInput({
        n,
        sx: Array.from({ length: n }, (_, i) => (i % 20) * 120 + 20),
        sy: Array.from({ length: n }, (_, i) => Math.floor(i / 20) * 80 + 20),
        W: 3000,
        H: 2000,
        labelDensity: 1,
        rest: true,
      }),
      memMany,
      measure,
    );
    expect(out.length).toBeLessThanOrEqual(320);
  });

  it("le dissolvenze arrivano a 1 e a 0 senza oscillare", () => {
    const mem = createLabelMemory();
    const base = makeInput({ n: 1, rest: true });
    let now = 1000;
    let more = true;
    for (let step = 0; step < 60 && more; step++) {
      now += 16;
      more = tickLabels(mem, now, base, measure, false).more;
    }
    expect(mem.lab.get(0)?.a).toBe(1);

    // Spegne le etichette (labelDensity: 0) e verifica che scenda fino a sparire.
    mem.labDirty = true;
    more = true;
    for (let step = 0; step < 60 && more; step++) {
      now += 16;
      more = tickLabels(mem, now, { ...base, labelDensity: 0 }, measure, false).more;
    }
    expect(mem.lab.has(0)).toBe(false);
  });
});
