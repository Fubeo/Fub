// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../../../ui/lifetime";
import { closeContextMenu } from "../../../../../ui/menu";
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
    setNavigator: vi.fn((on: boolean) => {
      ctx.navigator = on;
    }),
    selection: [],
    isolation: null,
    currentTitle: () => "Pianta della sala",
    outlineNow: () => {
      const leaf = { key: "b", name: "Tetto", kind: "Rettangolo", item: { role: "shape" }, children: [] };
      const layer = { key: "a", name: null, kind: null, item: { role: "layer" }, children: [leaf] };
      return { nodes: [layer], byKey: new Map<string, unknown>([["a", layer], ["b", leaf]]) };
    },
    options: {},
    ...overrides,
  } as unknown as EditorContext;
  return ctx;
}

describe("banda in fondo alla tavola (Piano 8 T8)", () => {
  afterEach(() => {
    closeContextMenu();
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

    // Il clic accende il navigatore, e la voce dice che è acceso
    nav.click();
    expect(ctx.setNavigator).toHaveBeenCalledWith(true);
    expect(nav.getAttribute("aria-pressed")).toBe("true");
    nav.click();
    expect(ctx.setNavigator).toHaveBeenLastCalledWith(false);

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

  it("è una barra «Vista e agganci», l'angolo solo nel Completo anche se la vista è girata", () => {
    const ctx = fakeCtx({ camera: { scale: 1, angle: 30, tx: 0, ty: 0 } } as Partial<EditorContext>);
    const life = openLifetime();
    const banda = createDrawBanda(ctx, life);
    banda.sync();
    expect(banda.element.getAttribute("role")).toBe("toolbar");
    expect(banda.element.getAttribute("aria-label")).toBe("Vista e agganci");
    expect(banda.element.querySelector<HTMLElement>('[data-banda="angle"]')!.hidden).toBe(true);
    // Le frecce: un bottone solo nel giro del Tab.
    expect([...banda.element.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.tabIndex === 0).length).toBe(1);
    life.close();
  });

  it("il numero dello zoom segue la camera senza ridisegnare la banda", () => {
    const ctx = fakeCtx();
    const life = openLifetime();
    const banda = createDrawBanda(ctx, life);
    banda.sync();
    const zoom = banda.element.querySelector<HTMLElement>('[data-banda="zoom"]')!;
    expect(zoom.querySelector("b")!.textContent).toBe("100 %");
    expect(zoom.querySelector("svg")).not.toBeNull();
    ctx.camera = { ...ctx.camera, scale: 0.76, angle: 90 };
    banda.syncZoom();
    expect(zoom.querySelector("b")!.textContent).toBe("76 %");
    expect(banda.element.querySelector('[data-banda="angle"]')!.textContent, "anche l'angolo segue la camera").toBe("90°");
    life.close();
  });

  it("il nome della scelta: il titolo, la catena di un oggetto, quanti oggetti", () => {
    const ctx = fakeCtx();
    const life = openLifetime();
    const banda = createDrawBanda(ctx, life);
    banda.sync();
    const what = banda.element.querySelector<HTMLElement>(".draw-banda-what")!;
    expect(what.textContent).toBe("Pianta della sala");
    ctx.selection = ["b"];
    banda.sync();
    expect(what.textContent).toBe("Livello › Tetto");
    ctx.selection = ["a", "b"];
    banda.sync();
    expect(what.textContent).toBe("2 oggetti scelti");
    life.close();
  });

  it("i menu: Spazio con la testata e lo spazio della superficie, Zoom con la riga prima di Adatta", () => {
    const run = vi.fn();
    const base = [
      { id: "simple", name: "Semplice", description: "Pochi strumenti, caselle grandi", group: "base", enabled: true },
      { id: "full", name: "Completo", description: "Gli strumenti e le lettere del Motore del disegno", group: "base", enabled: true },
    ] as const;
    const ctx = fakeCtx({
      options: {
        spaceMenu: {
          current: () => base[0],
          choices: () => base,
          actions: () => [],
          choose: run,
          subscribe: () => () => {},
        },
      },
    } as unknown as Partial<EditorContext>);
    const life = openLifetime();
    const banda = createDrawBanda(ctx, life);
    document.body.append(banda.element);
    banda.sync();
    const spazio = banda.element.querySelector<HTMLButtonElement>('[data-banda="space"]')!;
    expect(spazio.querySelector("b")!.textContent, "il nome dello spazio della superficie").toBe("Semplice");
    expect(spazio.getAttribute("aria-expanded")).toBe("false");
    spazio.click();
    expect(spazio.getAttribute("aria-expanded")).toBe("true");
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu.getAttribute("aria-label")).toBe("Spazio di lavoro");
    expect(menu.textContent).toContain("Pochi strumenti, caselle grandi");
    closeContextMenu();
    expect(spazio.getAttribute("aria-expanded")).toBe("false");
    banda.element.querySelector<HTMLButtonElement>('[data-banda="zoom"]')!.click();
    const zoomMenu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(zoomMenu.getAttribute("aria-label")).toBe("Zoom");
    expect(zoomMenu.querySelector('[role="separator"]')).not.toBeNull();
    life.close();
  });
});
