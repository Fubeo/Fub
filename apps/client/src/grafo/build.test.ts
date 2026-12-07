import { describe, expect, it } from "vitest";
import { buildGraph } from "./build";
import { lookOf } from "./looks";
import { readGraphPayload } from "./payload";
import { PRESETS } from "./sim";

const CONF = {
  v: 3 as const,
  physics: PRESETS.organico(),
  graphics: lookOf("organico"),
  preset: "organico" as const,
  base: "organico" as const,
  nodeStyle: "cerchi" as const,
};

describe("grafo/build", () => {
  it("assegna i quattro tipi, gli archi morbidi, toglie cappi e archi rotti, e rispetta pos/pins", () => {
    const payload = readGraphPayload({
      nodes: ["a.md", "#t", "img.png", "Manca"],
      edges: [
        { from: "a.md", to: "a.md" },
        { from: "a.md", to: "inesistente.md" },
        { from: "a.md", to: "#t" },
        { from: "a.md", to: "img.png" },
        { from: "a.md", to: "Manca" },
      ],
      tags: ["#t"],
      assets: ["img.png"],
      missing: ["Manca"],
    });
    const built = buildGraph(payload, {
      conf: CONF,
      load: 0,
      shuffle: 0,
      pos: new Map([["a.md", [42, -17]]]),
      pins: new Set(["a.md"]),
    });
    expect(built.w.n).toBe(4);
    expect(built.w.m).toBe(3);
    const ia = built.idx.get("a.md")!;
    expect(built.meta[ia]!.kind).toBe("note");
    expect(built.meta[built.idx.get("#t")!]!.kind).toBe("tag");
    expect(built.meta[built.idx.get("img.png")!]!.kind).toBe("file");
    expect(built.meta[built.idx.get("Manca")!]!.kind).toBe("ghost");
    expect(built.w.x[ia]).toBe(42);
    expect(built.w.y[ia]).toBe(-17);
    expect(built.w.fixed[ia]).toBe(1);
    expect(built.a[ia]).toBe(1);
    // Due archi morbidi (#t e img.png), uno duro (Manca)
    const softCount = Array.from(built.w.soft).filter((s) => s === 1).length;
    expect(softCount).toBe(2);
  });

  it("ordina i gruppi per conteggio poi nome, e manda il nono gruppo a -1", () => {
    const nodes = Array.from({ length: 10 }, (_, i) => `n${i}.md`);
    const groups: Record<string, string> = {};
    for (let i = 0; i < 9; i++) groups[`n${i}.md`] = `g${i}`;
    groups["n9.md"] = "g8"; // g8 ha 2 note -> vince per primo!
    const built = buildGraph(readGraphPayload({ nodes, edges: [], groups }), {
      conf: CONF,
      load: 0,
      shuffle: 0,
      pos: new Map(),
      pins: new Set(),
    });
    expect(built.groups).toHaveLength(8);
    expect(built.groups[0]).toBe("g8");
    // g7 è il nono gruppo -> -1
    const i7 = built.idx.get("n7.md")!;
    expect(built.meta[i7]!.g).toBe(-1);
  });

  it("la prova di carico è deterministica con lo stesso load", () => {
    const empty = readGraphPayload({ nodes: [], edges: [] });
    const a = buildGraph(empty, { conf: CONF, load: 40, shuffle: 0, pos: new Map(), pins: new Set() });
    const b = buildGraph(empty, { conf: CONF, load: 40, shuffle: 0, pos: new Map(), pins: new Set() });
    expect(a.w.n).toBe(40);
    expect(Array.from(a.w.ea)).toEqual(Array.from(b.w.ea));
    expect(Array.from(a.w.eb)).toEqual(Array.from(b.w.eb));
  });
});
