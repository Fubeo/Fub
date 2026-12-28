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

  it("nel Completo mostra il nome e il .segm del riempimento (col separatore) per le cinque forme del motore", () => {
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
      expect(row.element.querySelector(".draw-opzioni-nome")?.textContent).not.toBe("");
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

  it("la scheda dello spessore chiusa con Esc si riapre al primo clic", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const life = openLifetime();
    const ctx = fakeCtx({ tool: "rect" });
    const row = createToolOptionsRow({ host, ctx, lifetime: life });
    row.sync();
    const open = (): Element | null => document.querySelector(".draw-spessore");
    const btn = row.element.querySelector<HTMLButtonElement>(".draw-opzioni-wbtn")!;
    btn.click();
    expect(open()).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(open()).toBeNull();
    btn.click();
    expect(open()).not.toBeNull();
    // Cambiata la misura, il pulsante è lo stesso: un clic la chiude.
    document.querySelector<HTMLElement>(".draw-spessore input")!.focus();
    ctx.setWidth(9);
    row.sync();
    expect(row.element.querySelector(".draw-opzioni-wbtn")).toBe(btn);
    expect(btn.textContent).toContain("9");
    btn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    btn.click();
    expect(open()).toBeNull();
    life.close();
  });

  it("è una barra degli strumenti: un punto di Tab, le frecce la percorrono", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ctx = fakeCtx({ tool: "rect" });
    const life = openLifetime();
    const row = createToolOptionsRow({ host, ctx, lifetime: life });
    row.sync();
    expect(row.element.getAttribute("role")).toBe("toolbar");
    expect(row.element.getAttribute("aria-label")).toBe("Opzioni dello strumento");
    const controls = [...row.element.querySelectorAll<HTMLElement>("button")];
    expect(controls.filter((c) => c.tabIndex === 0)).toHaveLength(1);
    controls[0]!.focus();
    controls[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(controls[1]);
    controls[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(document.activeElement).toBe(controls[controls.length - 1]);
    life.close();
  });

  it("monta la fila dello strumento del motore dopo il nome, e la toglie quando il motore non ne ha", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ctx = fakeCtx({ tool: "pen", workspace: "full", motoreTool: "pen" });
    const life = openLifetime();
    const row = createToolOptionsRow({ host, ctx, lifetime: life });
    row.sync();
    // Senza fila del motore (la famiglia non è pronta) niente controlli finti.
    expect(row.element.hidden).toBe(true);

    const pezzo = document.createElement("div");
    pezzo.className = "fila-motore-prova";
    const campo = document.createElement("input");
    pezzo.append(campo);
    row.mettiMotore([pezzo]);
    expect(row.element.hidden).toBe(false);
    expect([...row.element.children].map((c) => c.className)).toEqual(["draw-opzioni-nome", "draw-opzioni-sep", "fila-motore-prova"]);
    // Un altro avviso con la stessa fila non la rifà: il campo resta dov'è.
    campo.focus();
    row.sync();
    expect(document.activeElement).toBe(campo);

    row.mettiMotore(null);
    expect(row.element.hidden).toBe(true);

    // Una forma del motore senza fila tiene il riempimento.
    ctx.motoreTool = "ellipse";
    row.sync();
    expect(row.element.hidden).toBe(false);
    expect(row.element.querySelectorAll(".segm button")).toHaveLength(3);
    life.close();
  });

  it("porta la penna di oggi con la Penna nel Completo e come cancella con la Gomma", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const pen = document.createElement("div");
    pen.className = "draw-group prova-penna";
    const eraser = document.createElement("div");
    eraser.className = "draw-group prova-gomma";
    eraser.append(document.createElement("button"));
    const ctx = fakeCtx({ tool: "pen", workspace: "full", motoreTool: null, penOptionGroups: { pen, eraser } });
    const life = openLifetime();
    const row = createToolOptionsRow({ host, ctx, lifetime: life });
    row.sync();
    expect(row.element.querySelector(".prova-penna")).toBe(pen);

    // Nel Semplice la penna di oggi non c'è, come nella riga di prima.
    ctx.workspace = "simple";
    row.sync();
    expect(row.element.querySelector(".prova-penna")).toBeNull();

    ctx.tool = "eraser";
    row.sync();
    expect(row.element.hidden).toBe(false);
    expect([...row.element.children].map((c) => c.className)).toEqual(["draw-opzioni-nome", "draw-opzioni-sep", "draw-group prova-gomma"]);

    // Senza i gruppi (il foglio di un PDF, una scheda) la Gomma non ha fila.
    ctx.penOptionGroups = null;
    row.sync();
    expect(row.element.hidden).toBe(true);
    life.close();
  });

  it("sta sopra la barra del foglio in basso, più in basso con la barra di lato, in alto senza barra", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ctx = fakeCtx({ tool: "rect" });
    const life = openLifetime();
    const row = createToolOptionsRow({ host, ctx, lifetime: life });
    row.sync();
    expect(row.element.dataset.at).toBe("top");

    const dock = document.createElement("div");
    dock.className = "pdk svk";
    dock.dataset.side = "basso";
    Object.defineProperty(dock, "offsetHeight", { configurable: true, get: () => 38 });
    host.append(dock);
    row.place();
    expect(row.element.dataset.at).toBeUndefined();
    expect(row.element.style.bottom).toBe("62px");

    dock.dataset.side = "destra";
    row.place();
    expect(row.element.style.bottom).toBe("14px");

    dock.dataset.side = "basso";
    dock.hidden = true;
    row.place();
    expect(row.element.style.bottom).toBe("14px");

    // Più larga della tavola meno 24 px: piegata.
    Object.defineProperty(host, "clientWidth", { configurable: true, get: () => 390 });
    Object.defineProperty(row.element, "scrollWidth", { configurable: true, get: () => 400 });
    row.place();
    expect(row.element.hasAttribute("data-fold")).toBe(true);
    Object.defineProperty(row.element, "scrollWidth", { configurable: true, get: () => 300 });
    row.place();
    expect(row.element.hasAttribute("data-fold")).toBe(false);
    life.close();
  });

  it("chiusa la vita, toglie la fila e non risponde più al motore", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ctx = fakeCtx({ tool: "rect" });
    const life = openLifetime();
    const row = createToolOptionsRow({ host, ctx, lifetime: life });
    row.sync();
    const prima = row.element.innerHTML;
    life.close();
    expect(row.element.isConnected).toBe(false);
    ctx.motoreTool = "pen";
    expect(() => row.mettiMotore([document.createElement("div")])).not.toThrow();
    expect(row.element.innerHTML).toBe(prima);
  });
});
