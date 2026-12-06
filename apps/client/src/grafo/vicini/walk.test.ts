import { describe, expect, it } from "vitest";
import { readWalk, walkCount } from "./walk";

describe("grafo/vicini/walk", () => {
  it("legge un payload a 1, 2 e 3 salti nei tre versi con fw/bw e total", () => {
    const w = readWalk({
      seed: "A.md",
      depth: 3,
      direction: "outbound",
      total: 165,
      nodes: [
        { doc: "B.md", depth: 1, via: "A.md", fw: true, bw: false },
        { doc: "C.md", depth: 2, via: "B.md", fw: true, bw: true },
        { doc: "D.md", depth: 3, via: "C.md", fw: false, bw: true },
      ],
      groups: { "A.md": "", "B.md": "sub" },
    });
    expect(w).not.toBeNull();
    if (!w) return;
    expect(w.seed).toBe("A.md");
    expect(w.depth).toBe(3);
    expect(w.dir).toBe("out");
    expect(w.total).toBe(165);
    expect(walkCount(w)).toBe(3);
    expect(w.d.get("A.md")).toBe(0);
    expect(w.d.get("D.md")).toBe(3);
    expect(w.via.get("C.md")).toBe("B.md");
    expect(w.edges).toEqual([
      { k: "A.md>B.md", a: "A.md", b: "B.md", fw: true, bw: false },
      { k: "B.md>C.md", a: "B.md", b: "C.md", fw: true, bw: true },
      { k: "C.md>D.md", a: "C.md", b: "D.md", fw: false, bw: true },
    ]);
    expect(w.groups.get("B.md")).toBe("sub");
  });

  it("salta i nodi con via sconosciuto e i loro figli, e scarta campi malformati", () => {
    const w = readWalk({
      seed: "A.md",
      nodes: [
        { doc: "Orfano.md", depth: 1, via: "Inesistente.md", fw: true, bw: false },
        { doc: "Figlio.md", depth: 2, via: "Orfano.md", fw: true, bw: false },
        { doc: "BadDepth.md", depth: 4, via: "A.md", fw: true, bw: false },
        { doc: "Ok.md", depth: 1, via: "A.md", fw: false, bw: true },
      ],
    });
    expect(w).not.toBeNull();
    if (!w) return;
    expect(w.depth).toBe(1);
    expect(w.dir).toBe("both");
    expect(walkCount(w)).toBe(1);
    expect(w.total).toBe(1);
    expect(w.d.has("Orfano.md")).toBe(false);
    expect(w.d.has("Figlio.md")).toBe(false);
    expect(w.d.has("Ok.md")).toBe(true);
  });

  it("rende null per payload spazzatura", () => {
    expect(readWalk(null)).toBeNull();
    expect(readWalk(42)).toBeNull();
    expect(readWalk({ seed: "", nodes: [] })).toBeNull();
    expect(readWalk({ seed: "A.md", nodes: "no" })).toBeNull();
  });
});
