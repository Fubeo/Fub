// @vitest-environment happy-dom
// Prove per `bench/fake-ipc-grafo.ts` (T12): neighbors, ordine/via dei pari, paginazione,
// GRAFO_TREES, localWalk e grafoLocalAction.
import { afterEach, describe, expect, it } from "vitest";
import type { IndexQuery } from "../src/host/contract";
import {
  bfsNeighbors,
  CORNICE_GRAPH_PAYLOAD,
  CORNICE_LOCAL_SEED,
  DEFAULT_GRAPH_PAYLOAD,
  GRAFO_RESPONSES,
  GRAFO_TREES,
  grafoLocalAction,
  isCorniceGraphRequested,
  localWalk,
  resetGrafoLocalStateForTest,
  type BenchGraphPayload,
} from "./fake-ipc-grafo";

afterEach(() => {
  resetGrafoLocalStateForTest();
});

const CHAIN: BenchGraphPayload = {
  nodes: ["a.md", "b.md", "c.md", "d.md"],
  edges: [
    { from: "a.md", to: "b.md" },
    { from: "b.md", to: "c.md" },
    { from: "c.md", to: "d.md" },
    { from: "a.md", to: "a.md" }, // cappio da saltare
  ],
};

function makeNeighborsQuery(
  docs: string[],
  direction: "outbound" | "inbound" | "both",
  depth: number,
  page?: { offset: number; limit: number },
): IndexQuery {
  return {
    kind: "neighbors",
    seeds: { any: [{ all: [{ negated: false, predicate: { kind: "docs", docs } }] }] },
    direction,
    depth,
    page: page ?? null,
  };
}

describe("bench/fake-ipc-grafo", () => {
  it("bfsNeighbors su una catena a 1, 2 e 3 salti nei tre versi", () => {
    expect(bfsNeighbors(CHAIN, ["a.md"], "outbound", 1)).toEqual([
      { doc: "b.md", via: "a.md", depth: 1 },
    ]);
    expect(bfsNeighbors(CHAIN, ["a.md"], "outbound", 2)).toEqual([
      { doc: "b.md", via: "a.md", depth: 1 },
      { doc: "c.md", via: "b.md", depth: 2 },
    ]);
    expect(bfsNeighbors(CHAIN, ["a.md"], "outbound", 3)).toEqual([
      { doc: "b.md", via: "a.md", depth: 1 },
      { doc: "c.md", via: "b.md", depth: 2 },
      { doc: "d.md", via: "c.md", depth: 3 },
    ]);
    expect(bfsNeighbors(CHAIN, ["d.md"], "inbound", 2)).toEqual([
      { doc: "c.md", via: "d.md", depth: 1 },
      { doc: "b.md", via: "c.md", depth: 2 },
    ]);
    expect(bfsNeighbors(CHAIN, ["b.md"], "both", 1)).toEqual([
      { doc: "a.md", via: "b.md", depth: 1 },
      { doc: "c.md", via: "b.md", depth: 1 },
    ]);
  });

  it("ordine e via dei pari seguono la frontiera del kernel e ordinano solo alla fine", () => {
    // Da s: p1 e p2 a depth 1 (in ordine p1, p2). p1 -> z, p2 -> z → z ha via p1.
    const g: BenchGraphPayload = {
      nodes: ["s.md", "p2.md", "p1.md", "z.md"],
      edges: [
        { from: "s.md", to: "p2.md" },
        { from: "s.md", to: "p1.md" },
        { from: "p2.md", to: "z.md" },
        { from: "p1.md", to: "z.md" },
      ],
    };
    const res = bfsNeighbors(g, ["s.md"], "outbound", 2);
    expect(res).toEqual([
      { doc: "p1.md", via: "s.md", depth: 1 },
      { doc: "p2.md", via: "s.md", depth: 1 },
      { doc: "z.md", via: "p1.md", depth: 2 },
    ]);
  });

  it("GRAFO_RESPONSES.neighbors gestisce paginazione, total e seme inesistente", () => {
    const handler = GRAFO_RESPONSES.neighbors!;
    const full = handler(makeNeighborsQuery(["Benvenuto.md"], "both", 3));
    expect(full.kind).toBe("neighbors");
    if (full.kind === "neighbors") {
      expect(full.value.total).toBe(5);
      expect(full.value.items.length).toBe(5);
    }

    const paged = handler(makeNeighborsQuery(["Benvenuto.md"], "both", 3, { offset: 1, limit: 2 }));
    if (paged.kind === "neighbors") {
      expect(paged.value.total).toBe(5);
      expect(paged.value.offset).toBe(1);
      expect(paged.value.items.length).toBe(2);
    }

    const missing = handler(makeNeighborsQuery(["NonEsiste.md"], "both", 3));
    if (missing.kind === "neighbors") {
      expect(missing.value.total).toBe(0);
      expect(missing.value.items).toEqual([]);
    }
  });

  it("GRAFO_TREES.graph porta lo stesso payload di DEFAULT_GRAPH_PAYLOAD", () => {
    const node = GRAFO_TREES.graph!;
    expect(node.node).toBe("custom");
    if (node.node === "custom") {
      expect(node.ns).toBe("fub:graph");
      expect(node.payload).toEqual(DEFAULT_GRAPH_PAYLOAD);
    }
  });

  it("localWalk rispetta limit, total intero, fw/bw nei due versi e groups col seme", () => {
    const g: BenchGraphPayload = {
      nodes: ["Radice.md", "A/Uno.md", "A/Due.md", "B/Tre.md"],
      edges: [
        { from: "Radice.md", to: "A/Uno.md" },
        { from: "A/Uno.md", to: "Radice.md" },
        { from: "A/Due.md", to: "Radice.md" },
        { from: "Radice.md", to: "B/Tre.md" },
      ],
    };
    const walk = localWalk(g, "Radice.md", 1, "both", 2);
    expect(walk.total).toBe(3);
    expect(walk.nodes.length).toBe(2);
    expect(walk.nodes[0]).toEqual({
      doc: "A/Due.md",
      via: "Radice.md",
      depth: 1,
      fw: false,
      bw: true,
    });
    expect(walk.nodes[1]).toEqual({
      doc: "A/Uno.md",
      via: "Radice.md",
      depth: 1,
      fw: true,
      bw: true,
    });
    expect(walk.groups).toEqual({
      "Radice.md": "",
      "A/Due.md": "A",
      "A/Uno.md": "A",
    });
  });

  it("grafoLocalAction cambia salti e verso, ignora valori sbagliati e rende null su altre azioni", () => {
    const r1 = grafoLocalAction("depth", { depth: 2 });
    expect(r1?.node).toBe("custom");
    if (r1?.node === "custom") {
      expect((r1.payload as { depth: number }).depth).toBe(2);
    }
    const r2 = grafoLocalAction("depth", { depth: 99 });
    if (r2?.node === "custom") {
      expect((r2.payload as { depth: number }).depth).toBe(2);
    }
    const r3 = grafoLocalAction("direction", { direction: "outbound" });
    if (r3?.node === "custom") {
      expect((r3.payload as { direction: string }).direction).toBe("outbound");
    }
    expect(grafoLocalAction("open", { doc: "Benvenuto.md" })).toBeNull();
  });

  it("CORNICE_GRAPH_PAYLOAD porta il vault di prova della cornice e la strada Le barche → Riunione del 4 novembre", () => {
    expect(isCorniceGraphRequested(new URLSearchParams("grafo=cornice"))).toBe(true);
    expect(isCorniceGraphRequested(new URLSearchParams("grafo=locale&grafoVault=cornice"))).toBe(true);
    expect(isCorniceGraphRequested(new URLSearchParams("grafo=locale"))).toBe(false);
    expect(isCorniceGraphRequested(new URLSearchParams(""))).toBe(false);

    expect(CORNICE_GRAPH_PAYLOAD.nodes).toContain(CORNICE_LOCAL_SEED);
    expect(CORNICE_GRAPH_PAYLOAD.nodes).toContain("Progetti/Mostra/Opere/Le barche.md");
    expect(CORNICE_GRAPH_PAYLOAD.nodes).toContain("Riunioni/Riunione del 4 novembre.md");

    // Da «Le barche» a «Riunione del 4 novembre» la strada più corta passa per «Mostra di primavera» (2 passi).
    const walk = bfsNeighbors(
      CORNICE_GRAPH_PAYLOAD,
      ["Progetti/Mostra/Opere/Le barche.md"],
      "both",
      3,
    );
    const dest = walk.find((item) => item.doc === "Riunioni/Riunione del 4 novembre.md");
    expect(dest).toEqual({
      doc: "Riunioni/Riunione del 4 novembre.md",
      via: CORNICE_LOCAL_SEED,
      depth: 2,
    });

    // Da «Mostra di primavera» a «Sintassi di Fub» non c'è strada (due componenti distinte come in vault.js).
    const fromMostra = bfsNeighbors(CORNICE_GRAPH_PAYLOAD, [CORNICE_LOCAL_SEED], "both", 10);
    expect(fromMostra.some((item) => item.doc === "Guida/Sintassi di Fub.md")).toBe(false);
  });
});
