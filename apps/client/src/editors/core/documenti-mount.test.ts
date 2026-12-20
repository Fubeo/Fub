// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { RICH_PROFILE } from "./component-surfaces";
import { documentiFactory } from "./documenti-mount";
import { PARTS } from "./documenti-parti";
import type { EditorSurface, SurfaceFactory, SurfaceMountContext } from "./registry";

function legacy(): SurfaceFactory & { readonly mount: ReturnType<typeof vi.fn> } {
  return { mount: vi.fn((_profile: string, _context: SurfaceMountContext) => ({ surfaceId: "vecchio" }) as unknown as EditorSurface) };
}

const context = (over: Partial<SurfaceMountContext> = {}): SurfaceMountContext => ({
  paneId: "pane:1",
  documentId: "Lettera.docx",
  parent: document.createElement("div"),
  ...over,
});

describe("quale editor dei documenti si monta (T21)", () => {
  it("senza la bandiera resta l'editor di prima, senza caricare il nuovo", async () => {
    const old = legacy();
    expect(await documentiFactory(old, { enabled: false })).toBe(old);
  });

  it("con la bandiera, nelle schede delle lavagne resta l'editor di prima", async () => {
    const old = legacy();
    const factory = await documentiFactory(old, { enabled: true });
    expect(factory).not.toBe(old);
    for (const over of [{ compact: true }, { hosted: true }, { pageless: true }] as const) {
      factory.mount(RICH_PROFILE, context(over));
    }
    expect(old.mount).toHaveBeenCalledTimes(3);
  });

  it("ogni parte si carica una volta sola e ha un nome suo, e scrivere viene per primo", async () => {
    const names = (await Promise.all(PARTS.map((load) => load({}, { sessions: { createCopy: vi.fn() } })))).map((part) => part.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names[0]).toBe("input");
  });
});
