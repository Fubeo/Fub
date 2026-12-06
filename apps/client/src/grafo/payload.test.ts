import { describe, expect, it } from "vitest";
import { readGraphPayload } from "./payload";

describe("grafo/payload", () => {
  it("legge un payload completo con assets, tags, missing, groups, local e group_by none", () => {
    const p = readGraphPayload({
      nodes: ["b.md", "a.md", "#tag", "foto.png", "Manca"],
      edges: [{ from: "a.md", to: "b.md" }, { from: "a.md" }],
      modified: { "a.md": "1700000000000" },
      groups: { "a.md": "sub", "b.md": "" },
      local: { seed: "a.md", depth: 2, direction: "outbound" },
      filter: { show_orphans: false, show_attachments: true, show_tags: true, show_missing: true },
      group_by: "none",
      query: "tag:fub",
      query_invalid: true,
      group_queries: ["a", "b"],
      tags: ["#tag"],
      missing: ["Manca"],
      assets: ["foto.png", "non-presente.png"],
    });
    expect(p.nodes).toEqual(["#tag", "Manca", "a.md", "b.md", "foto.png"]);
    expect(p.edges).toEqual([{ from: "a.md", to: "b.md" }]);
    expect(p.modified["a.md"]).toBe(1700000000000);
    expect(p.groups["a.md"]).toBe("sub");
    expect(p.groups["b.md"]).toBeUndefined();
    expect(p.groupBy).toBe("none");
    expect(p.assets.has("foto.png")).toBe(true);
    expect(p.assets.has("non-presente.png")).toBe(false);
    expect(p.tags.has("#tag")).toBe(true);
    expect(p.missing.has("Manca")).toBe(true);
    expect(p.query).toBe("tag:fub");
    expect(p.queryInvalid).toBe(true);
    expect(p.groupQueries).toEqual(["a", "b"]);
  });

  it("payload minimo e spazzatura non lanciano mai", () => {
    const min = readGraphPayload({ nodes: ["a.md"], edges: [] });
    expect(min.nodes).toEqual(["a.md"]);
    expect(min.groupBy).toBe("folder");
    expect(min.filter.showOrphans).toBe(true);
    expect(min.assets.size).toBe(0);

    for (const bad of [null, 42, "x", [], { nodes: "no", edges: 5 }]) {
      const p = readGraphPayload(bad);
      expect(p.nodes).toEqual([]);
      expect(p.edges).toEqual([]);
    }
  });
});
