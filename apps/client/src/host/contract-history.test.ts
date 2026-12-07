import { describe, expect, it } from "vitest";
import fixture from "../__fixtures__/history-tree.json";
import { acceptsHistoryTree } from "./contract-history";

describe("contract-history (fub:history-tree)", () => {
  it("accetta ogni campione della fixture generata da Rust", () => {
    expect(Array.isArray(fixture)).toBe(true);
    expect(fixture.length).toBeGreaterThan(0);
    for (const sample of fixture) {
      expect(acceptsHistoryTree(sample)).toBe(true);
    }
  });

  it("rifiuta payload malformati (ts non numero, ActionRef senza action, kind ignoto)", () => {
    const valid = structuredClone(fixture[0]) as Record<string, unknown>;
    expect(acceptsHistoryTree(valid)).toBe(true);

    expect(acceptsHistoryTree(null)).toBe(false);
    expect(acceptsHistoryTree({ ...valid, doc: "" })).toBe(false);

    const badTs = structuredClone(valid) as { versions: Record<string, unknown>[] };
    badTs.versions[0].ts = "123";
    expect(acceptsHistoryTree(badTs)).toBe(false);

    const badAction = structuredClone(valid) as { versions: { open: Record<string, unknown> }[] };
    delete badAction.versions[0].open.action;
    expect(acceptsHistoryTree(badAction)).toBe(false);

    const badKind = structuredClone(valid) as { preview?: Record<string, unknown> };
    if (badKind.preview) {
      badKind.preview.kind = "unknown";
      expect(acceptsHistoryTree(badKind)).toBe(false);
    }
  });
});
