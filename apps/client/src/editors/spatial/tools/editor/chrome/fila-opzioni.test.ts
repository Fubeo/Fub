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

  it("nel Completo mostra il solo .segm del riempimento (col separatore) per le cinque forme del motore", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ctx = fakeCtx({ tool: "pen", workspace: "full", shapeFill: "tinta", motoreTool: null });
    const life = openLifetime();
    const row = createToolOptionsRow({ host, ctx, lifetime: life });

    for (const engineTool of ["rectangle", "roundedRectangle", "ellipse", "polygon", "star"] as const) {
      ctx.motoreTool = engineTool;
      row.sync();
      expect(row.element.hidden, engineTool).toBe(false);
      expect(row.element.querySelectorAll(".draw-opzioni-sep")).toHaveLength(1);
      expect(row.element.querySelector(".draw-opzioni-nome")).toBeNull();
      expect(row.element.querySelectorAll(".draw-opzioni-col")).toHaveLength(0);
      expect(row.element.querySelector(".draw-opzioni-wbtn")).toBeNull();
      expect(row.element.querySelector(".draw-opzioni-step")).toBeNull();
      const segBtns = Array.from(row.element.querySelectorAll<HTMLButtonElement>(".segm button"));
      expect(segBtns.map((b) => b.textContent)).toEqual(["Vuoto", "Tinta", "Pieno"]);
      expect(segBtns[1]!.getAttribute("aria-checked")).toBe("true");
    }

    // Cambiare la scelta nel Completo aggiorna ctx.shapeFill e resta passando a un'altra forma.
    row.element.querySelector<HTMLButtonElement>('.segm button[data-v="pieno"]')!.click();
    expect(ctx.shapeFill).toBe("pieno");
    ctx.motoreTool = "rectangle";
    row.sync();
    expect(row.element.querySelector('.segm button[data-v="pieno"]')?.getAttribute("aria-checked")).toBe("true");

    // Strumenti del motore diversi dalle 5 forme nascondono l'intera fila.
    for (const nonShape of ["selection", "pen", "lineSegment", "arc", "spiral"] as const) {
      ctx.motoreTool = nonShape;
      row.sync();
      expect(row.element.hidden, nonShape).toBe(true);
    }

    // In sola lettura o in scheda compatta non compare nemmeno sulle forme del motore.
    ctx.motoreTool = "rectangle";
    ctx.editable = () => false;
    row.sync();
    expect(row.element.hidden).toBe(true);

    life.close();
  });

  it("sincronizza la pastiglia del .segm tramite ctx.syncShapeFill e mantiene la scelta cambiando strumento", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ctx = fakeCtx({ tool: "rect", workspace: "simple", shapeFill: "tinta", motoreTool: null });
    const life = openLifetime();
    const row = createToolOptionsRow({ host, ctx, lifetime: life });
    row.sync();

    // Sync diretto (come dal contagocce o dalla scheda colore).
    ctx.shapeFill = "vuoto";
    ctx.syncShapeFill?.();
    expect(row.element.querySelector('.segm button[data-v="vuoto"]')?.getAttribute("aria-checked")).toBe("true");
    expect(row.element.querySelector('.segm button[data-v="tinta"]')?.getAttribute("aria-checked")).toBe("false");

    ctx.shapeFill = "pieno";
    ctx.syncShapeFill?.();
    expect(row.element.querySelector('.segm button[data-v="pieno"]')?.getAttribute("aria-checked")).toBe("true");

    // Cambiare strumento verso uno senza riempimento e poi tornare a una forma mantiene "pieno".
    ctx.tool = "pen";
    row.sync();
    ctx.tool = "line";
    row.sync();
    ctx.tool = "ellipse";
    row.sync();
    expect(ctx.shapeFill).toBe("pieno");
    expect(row.element.querySelector('.segm button[data-v="pieno"]')?.getAttribute("aria-checked")).toBe("true");

    // Anche su una forma del motore nel Completo syncShapeFill aggiorna il .segm.
    ctx.workspace = "full";
    ctx.motoreTool = "polygon";
    row.sync();
    ctx.shapeFill = "vuoto";
    ctx.syncShapeFill?.();
    expect(row.element.querySelector('.segm button[data-v="vuoto"]')?.getAttribute("aria-checked")).toBe("true");

    life.close();
  });
});
