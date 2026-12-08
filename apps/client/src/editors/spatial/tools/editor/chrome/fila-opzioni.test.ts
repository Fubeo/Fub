// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../../../ui/lifetime";
import type { EditorContext } from "../context";
import { createToolOptionsRow, optsVisibleForTool } from "./fila-opzioni";

function fakeCtx(overrides: Partial<EditorContext> = {}): EditorContext {
  const style = { color: "#1d1d1b", width: 3 };
  const ctx = {
    tool: "rect",
    workspace: "simple",
    compact: false,
    shapeFill: "tinta",
    camera: { scale: 1, angle: 0, tx: 0, ty: 0 },
    grid: { shown: false, snap: false, step: 20, shapes: true, steady: { amount: 0, string: false } },
    editable: () => true,
    style: () => style,
    toolLabel: () => "draw.tool.rect",
    setColor: vi.fn((c: string) => {
      style.color = c;
    }),
    setWidth: vi.fn((w: number) => {
      style.width = w;
    }),
    syncPenOptions: vi.fn(),
    changeGrid: vi.fn((g) => {
      ctx.grid = g;
    }),
    opzioneMotore: vi.fn(),
    colorWell: { element: document.createElement("div") },
    ...overrides,
  } as unknown as EditorContext;
  return ctx;
}

describe("fila delle opzioni dello strumento (Piano 8 T11 + T23)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
  });

  it("si mostra solo per gli strumenti che hanno opzioni in modifica", () => {
    expect(optsVisibleForTool("select", true, false)).toBe(false);
    expect(optsVisibleForTool("rect", true, false)).toBe(true);
    expect(optsVisibleForTool("star", true, false)).toBe(true);
    expect(optsVisibleForTool("pen", false, false)).toBe(false);
    expect(optsVisibleForTool("pen", true, true)).toBe(false);
  });

  it("con uno strumento del motore scelto la fila della penna di prima non resta sul foglio", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ctx = fakeCtx({ tool: "pen", motoreTool: null });
    const life = openLifetime();
    const row = createToolOptionsRow({ host, ctx, lifetime: life });
    row.sync();
    expect(row.element.hidden).toBe(false);

    // La Selezione del Completo: `ctx.tool` resta la penna.
    ctx.motoreTool = "selection";
    row.sync();
    expect(row.element.hidden).toBe(true);

    ctx.motoreTool = null;
    row.sync();
    expect(row.element.hidden).toBe(false);
    life.close();
  });

  it("mostra il .segm Riempimento Vuoto/Tinta/Pieno per le 5 forme e aggiorna ctx.shapeFill", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ctx = fakeCtx({ tool: "rect", shapeFill: "tinta" });
    const life = openLifetime();

    const row = createToolOptionsRow({ host, ctx, lifetime: life });
    row.sync();
    expect(row.element.hidden).toBe(false);

    const segBtns = Array.from(row.element.querySelectorAll<HTMLButtonElement>(".segm button"));
    expect(segBtns.map((b) => b.textContent)).toEqual(["Vuoto", "Tinta", "Pieno"]);
    expect(segBtns[1]!.getAttribute("aria-checked")).toBe("true");

    segBtns[2]!.click();
    expect(ctx.shapeFill).toBe("pieno");

    segBtns[0]!.click();
    expect(ctx.shapeFill).toBe("vuoto");

    life.close();
  });

  it("mostra la levigatura per la penna e i passi Lati/Punte/Raggio per le nuove forme", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ctx = fakeCtx({ tool: "pen" });
    const life = openLifetime();
    const row = createToolOptionsRow({ host, ctx, lifetime: life });
    row.sync();

    const smBtns = Array.from(row.element.querySelectorAll<HTMLButtonElement>(".segm button"));
    expect(smBtns.map((b) => b.textContent)).toEqual(["Poca", "Media", "Molta"]);
    smBtns[2]!.click();
    expect(ctx.changeGrid).toHaveBeenCalled();

    ctx.tool = "star";
    row.sync();
    const stepBtns = Array.from(row.element.querySelectorAll<HTMLButtonElement>(".draw-opzioni-step-b"));
    expect(stepBtns).toHaveLength(2);
    stepBtns[1]!.click();
    expect(row.element.querySelector(".draw-opzioni-step-v")?.textContent).toBe("6");

    life.close();
  });
});
