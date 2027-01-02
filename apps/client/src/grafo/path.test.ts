// Prove per `grafo/path.ts` (T4): catena, anello, pari dal kernel, miss, cambio vault, race e clearPath.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  root: "/vault-a" as string | null,
  edges: [] as [string, string][],
  assets: new Set<string>(),
  delayMs: 0,
};

vi.mock("../state/vault", () => ({
  openVaultRoot: () => state.root,
}));

vi.mock("../ui/notify", () => ({
  notify: vi.fn(),
}));

vi.mock("../host/query", () => ({
  WITHOUT_PAGE: { offset: 0, limit: 100000 },
  vaultEntries: async () => ({
    items: [...state.assets].map((id) => ({ id, kind: "asset" })),
    offset: 0,
    total: state.assets.size,
  }),
  neighbors: async (
    seeds: readonly string[],
    direction: "outbound" | "inbound" | "both",
    depth: number,
  ) => {
    if (state.delayMs > 0) await new Promise((r) => setTimeout(r, state.delayMs));
    const items: { doc: string; via: string; depth: number }[] = [];
    for (const seed of seeds) {
      const seen = new Set<string>([seed]);
      let frontier = [seed];
      for (let d = 1; d <= depth && frontier.length > 0; d++) {
        const next: string[] = [];
        for (const u of frontier) {
          const nbs: string[] = [];
          for (const [a, b] of state.edges) {
            if ((direction === "outbound" || direction === "both") && a === u) nbs.push(b);
            if ((direction === "inbound" || direction === "both") && b === u) nbs.push(a);
          }
          nbs.sort();
          for (const v of nbs) {
            if (seen.has(v)) continue;
            seen.add(v);
            items.push({ doc: v, via: u, depth: d });
            next.push(v);
          }
        }
        frontier = next;
      }
    }
    return { items, offset: 0, total: items.length };
  },
}));

import { askPath, clearPath, currentPath, findPath, pathNoteRemoved, pathNoteRenamed, registerPathAsk, selectPath } from "./path";

beforeEach(() => {
  state.root = "/vault-a";
  state.edges = [
    ["a.md", "b.md"],
    ["b.md", "c.md"],
    ["c.md", "d.md"],
    ["d.md", "c.md"], // arco nei due versi tra c e d
    ["a.md", "e.md"],
    ["e.md", "d.md"], // scorciatoia a 2 passi vs 3
    ["x.md", "y.md"], // componente separata
  ];
  state.assets = new Set(["img.png"]);
  state.delayMs = 0;
  clearPath();
});

afterEach(() => {
  clearPath();
});

describe("grafo/path", () => {
  it("trova la strada più corta su catena e anello con direzioni esatte", async () => {
    const p1 = await findPath("a.md", "d.md");
    expect("miss" in p1).toBe(false);
    if (!("miss" in p1)) {
      expect(p1.ids).toEqual(["a.md", "e.md", "d.md"]);
      expect(p1.dirs).toEqual(["→", "→"]);
    }

    // Arco bidirezionale c <-> d
    const p2 = await findPath("c.md", "d.md");
    expect("miss" in p2).toBe(false);
    if (!("miss" in p2)) {
      expect(p2.ids).toEqual(["c.md", "d.md"]);
      expect(p2.dirs).toEqual(["↔"]);
    }

    // Arco in ingresso d <- e
    const p3 = await findPath("d.md", "e.md");
    expect("miss" in p3).toBe(false);
    if (!("miss" in p3)) {
      expect(p3.ids).toEqual(["d.md", "e.md"]);
      expect(p3.dirs).toEqual(["←"]);
    }
  });

  it("rispetta i pari dati dal kernel senza riordinare", async () => {
    // Due strade a 2 passi da a.md a z.md: via b1.md e via b2.md.
    state.edges = [
      ["a.md", "b1.md"],
      ["a.md", "b2.md"],
      ["b1.md", "z.md"],
      ["b2.md", "z.md"],
    ];
    const p = await findPath("a.md", "z.md");
    expect("miss" in p).toBe(false);
    if (!("miss" in p)) {
      expect(p.ids).toEqual(["a.md", "b1.md", "z.md"]);
    }
  });

  it("restituisce miss per nota irraggiungibile, stessa nota e allegato", async () => {
    expect(await findPath("a.md", "x.md")).toEqual({ miss: "none" });
    expect(await findPath("a.md", "a.md")).toEqual({ miss: "same" });
    expect(await findPath("a.md", "img.png")).toEqual({ miss: "not-note" });
  });

  it("askPath restituisce la strada scelta e null se annullata", async () => {
    const off1 = registerPathAsk(async () => "c.md");
    const chosen = await askPath("a.md");
    off1();
    expect(chosen?.ids).toEqual(["a.md", "b.md", "c.md"]);
    expect(currentPath()?.to).toBe("c.md");

    const off2 = registerPathAsk(async () => null);
    const cancelled = await askPath("a.md");
    off2();
    expect(cancelled).toBeNull();
  });

  it("currentPath torna null dopo un cambio di vault", async () => {
    await selectPath("a.md", "c.md");
    expect(currentPath()?.to).toBe("c.md");
    state.root = "/vault-b";
    expect(currentPath()).toBeNull();
  });

  it("la strada accesa segue una nota rinominata, in mezzo o in capo", async () => {
    await selectPath("a.md", "c.md");
    pathNoteRenamed("b.md", "Archivio/Beta.md");
    expect(currentPath()).toMatchObject({ from: "a.md", to: "c.md", ids: ["a.md", "Archivio/Beta.md", "c.md"], dirs: ["→", "→"] });
    pathNoteRenamed("a.md", "Alfa.md");
    pathNoteRenamed("c.md", "Gamma.md");
    expect(currentPath()).toMatchObject({ from: "Alfa.md", to: "Gamma.md", ids: ["Alfa.md", "Archivio/Beta.md", "Gamma.md"] });
  });

  it("la strada accesa si toglie quando una delle sue note è eliminata, e solo allora", async () => {
    await selectPath("a.md", "c.md");
    const lit = currentPath();
    pathNoteRemoved("x.md");
    pathNoteRenamed("x.md", "z.md");
    expect(currentPath()).toBe(lit);
    pathNoteRemoved("b.md");
    expect(currentPath()).toBeNull();
  });

  it("una risposta che arriva dopo clearPath non riaccende la strada", async () => {
    state.delayMs = 25;
    const pending = selectPath("a.md", "c.md");
    clearPath();
    const res = await pending;
    expect(res).toBeNull();
    expect(currentPath()).toBeNull();
  });
});
