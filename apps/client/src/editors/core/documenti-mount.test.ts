// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { PARTS } from "./documenti-parti";

describe("le parti dell'editor dei documenti", () => {
  it("ognuna si carica una volta sola e ha un nome suo, e scrivere viene per primo", async () => {
    const names = (await Promise.all(PARTS.map((load) => load({}, { sessions: { createCopy: vi.fn() } })))).map((part) => part.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names[0]).toBe("input");
  });
});
