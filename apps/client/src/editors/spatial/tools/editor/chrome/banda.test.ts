// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../../../ui/lifetime";
import type { EditorContext } from "../context";
import { createDrawBanda } from "./banda";

function fakeCtx(overrides: Partial<EditorContext> = {}): EditorContext {
  const root = document.createElement("div");
  document.body.append(root);
  const ctx = {
    root,
    workspace: "simple",
    compact: false,
    outline: false,
    navigator: null,
    camera: { scale: 1, angle: 0, tx: 0, ty: 0 },
    grid: { shown: false, snap: false, step: 20, shapes: true },
    editable: () => true,
    selectedUnits: () => [],
    boundsOf: () => null,
    currentPage: () => ({ width: 800, height: 600 }),
    setSpace: vi.fn(),
    zoomBy: vi.fn(),
    fit: vi.fn(),
    setCamera: vi.fn(),
    viewCenter: () => [400, 300] as const,
    changeGrid: vi.fn((g) => {
      ctx.grid = g;
    }),
    setOutline: vi.fn((on: boolean) => {
      ctx.outline = on;
    }),
    showNavigator: vi.fn(),
    ...overrides,
  } as unknown as EditorContext;
  return ctx;
}

describe("banda in fondo alla tavola (Piano 8 T8)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mostra le voci nei due spazi, nasconde angolo=0 e Navigatore nel Semplice", () => {
    const ctx = fakeCtx({ workspace: "simple" });
    const life = openLifetime();
    const banda = createDrawBanda(ctx, life);
    ctx.root.append(banda.element);
    banda.sync();

    expect(banda.element.hidden).toBe(false);
    const angle = banda.element.querySelector<HTMLElement>('[data-banda="angle"]')!;
    const nav = banda.element.querySelector<HTMLElement>('[data-banda="nav"]')!;
    const xy = banda.element.querySelector<HTMLElement>('[data-banda="xy"]')!;

    expect(angle.hidden).toBe(true);
    expect(nav.hidden).toBe(true);
    expect(xy.textContent).toBe("800 × 600");

    // Con coordinate del puntatore mostra x / y
    banda.setPointerCoords(12.4, 48.6);
    expect(xy.textContent).toContain("12");
    expect(xy.textContent).toContain("49");

    // Passando al Completo mostra angolo e Navigatore
    ctx.workspace = "full";
    banda.sync();
    expect(angle.hidden).toBe(false);
    expect(nav.hidden).toBe(false);

    life.close();
  });

  it("Aggancia commuta snap e aria-pressed, e in sola lettura la banda si nasconde", () => {
    const ctx = fakeCtx();
    const life = openLifetime();
    const banda = createDrawBanda(ctx, life);
    banda.sync();

    const snapBtn = banda.element.querySelector<HTMLButtonElement>('[data-banda="snap"]')!;
    expect(snapBtn.getAttribute("aria-pressed")).toBe("false");
    snapBtn.click();
    expect(ctx.grid.snap).toBe(true);
    expect(snapBtn.getAttribute("aria-pressed")).toBe("true");
    expect(snapBtn.classList.contains("draw-banda-on")).toBe(true);

    ctx.editable = () => false;
    banda.sync();
    expect(banda.element.hidden).toBe(true);

    life.close();
  });
});
