import { describe, expect, it, vi } from "vitest";
import { assetDocs, linkPairs, reach } from "./data";

const mockNeighbors = vi.fn();
const mockVaultEntries = vi.fn();

vi.mock("../host/query", () => ({
  WITHOUT_PAGE: Symbol("senza-finestra"),
  neighbors: (...args: unknown[]) => mockNeighbors(...args),
  vaultEntries: (...args: unknown[]) => mockVaultEntries(...args),
}));

describe("grafo/data", () => {
  it("reach costruisce d e via dalla risposta neighbors", async () => {
    mockNeighbors.mockResolvedValueOnce({
      items: [
        { doc: "B.md", via: "A.md", depth: 1 },
        { doc: "C.md", via: "B.md", depth: 2 },
      ],
      offset: 0,
      total: 2,
    });
    const res = await reach("A.md", "both", 255);
    expect(res.d.get("A.md")).toBe(0);
    expect(res.d.get("B.md")).toBe(1);
    expect(res.d.get("C.md")).toBe(2);
    expect(res.via.get("C.md")).toBe("B.md");
  });

  it("linkPairs raccoglie le coppie via\\0doc in uscita", async () => {
    mockNeighbors.mockResolvedValueOnce({
      items: [
        { doc: "B.md", via: "A.md", depth: 1 },
        { doc: "A.md", via: "B.md", depth: 1 },
      ],
      offset: 0,
      total: 2,
    });
    const pairs = await linkPairs(["A.md", "B.md"]);
    expect(pairs.has("A.md\u0000B.md")).toBe(true);
    expect(pairs.has("B.md\u0000A.md")).toBe(true);
    expect(await linkPairs([])).toEqual(new Set());
  });

  it("assetDocs elenca gli allegati da vaultEntries", async () => {
    mockVaultEntries.mockResolvedValueOnce({
      items: [{ id: "img/foto.png" }, { id: "doc.pdf" }],
      offset: 0,
      total: 2,
    });
    const assets = await assetDocs();
    expect(assets).toEqual(new Set(["img/foto.png", "doc.pdf"]));
  });
});
