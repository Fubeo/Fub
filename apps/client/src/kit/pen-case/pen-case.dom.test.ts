// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { penCaseText } from "../../ui/astuccio-testi";
import { mountPenCase, type PenCaseSide, type PenCaseSnapshot, type PenCaseTool } from "./pen-case";

afterEach(() => {
  document.body.replaceChildren();
});

describe("kit/pen-case", () => {
  it("monta la barra .pdk, apre le famiglie col tasto destro, cambia lato e si smonta senza residui", () => {
    const stage = document.createElement("div");
    document.body.append(stage);
    const life = openLifetime();

    let tool: PenCaseTool = "pen";
    let side: PenCaseSide = "basso";
    const onUndo = vi.fn();

    const snap = (): PenCaseSnapshot => ({
      tool,
      nav: "hand",
      shape: "rect",
      side,
      penKind: "ballpoint",
      color: "#1c1f1e",
      width: 1.25,
      group: tool === "pen" ? "pen" : null,
      canUndo: true,
      canRedo: false,
      writable: true,
    });

    const pc = mountPenCase({
      stage,
      text: penCaseText(),
      read: snap,
      onTool: (t) => {
        tool = t;
      },
      onSide: (s) => {
        side = s;
      },
      onPenKind: () => {},
      onColor: () => {},
      onWidth: () => {},
      onUndo,
      onRedo: () => {},
      life,
    });

    pc.show(true);
    expect(pc.element.hidden).toBe(false);

    // Secondo clic su penna apre la finestrella stile
    stage.querySelector<HTMLButtonElement>('[data-pdk="pen"]')?.click();
    expect(stage.querySelector('.pdk-pop[data-kind="style"]')).not.toBeNull();

    // Tasto destro sulla famiglia forme apre la finestrella famiglia
    const shapeBtn = stage.querySelector<HTMLButtonElement>('[data-pdk="shape"]')!;
    shapeBtn.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    expect(stage.querySelector('.pdk-pop[data-kind="family-shape"]')).not.toBeNull();

    // Clic sulla maniglia -> scelta lato -> sinistra
    stage.querySelector<HTMLButtonElement>(".pdk-grip")?.click();
    stage.querySelector<HTMLButtonElement>('[data-side="sinistra"]')?.click();
    expect(side).toBe("sinistra");
    expect(pc.element.dataset.side).toBe("sinistra");

    // Annulla
    stage.querySelector<HTMLButtonElement>('[data-pdk="undo"]')?.click();
    expect(onUndo).toHaveBeenCalledTimes(1);

    life.close();
    expect(stage.querySelector(".pdk")).toBeNull();
  });

  it("sotto la punta della penna e dell'evidenziatore c'è il segno del loro colore, e cambia con lui", () => {
    const stage = document.createElement("div");
    document.body.append(stage);
    const life = openLifetime();
    let pen = "#1c1f1e";
    const pc = mountPenCase({
      stage,
      text: penCaseText(),
      read: () => ({
        tool: "pen",
        nav: "hand",
        shape: "rect",
        side: "basso",
        penKind: "fountain",
        color: pen,
        width: 1.25,
        group: "pen",
        canUndo: false,
        canRedo: false,
        writable: true,
        trace: { pen, hi: "#ffe45c" },
      }),
      onTool: () => {},
      onSide: () => {},
      onPenKind: () => {},
      onColor: () => {},
      onWidth: () => {},
      onUndo: () => {},
      onRedo: () => {},
      life,
    });
    pc.show(true);
    pc.paint();
    const penTrace = stage.querySelector<SVGSVGElement>('[data-pdk="pen"] .pdk-tr');
    const hiTrace = stage.querySelector<SVGSVGElement>('[data-pdk="hi"] .pdk-tr');
    expect(penTrace?.dataset.k).toBe("pen");
    expect(penTrace?.dataset.pen).toBe("fountain");
    expect(penTrace?.style.getPropertyValue("--c")).toBe("#1c1f1e");
    expect(penTrace?.getAttribute("aria-hidden")).toBe("true");
    expect(hiTrace?.dataset.k).toBe("hi");
    expect(hiTrace?.style.getPropertyValue("--c")).toBe("#ffe45c");
    // Il segno viene prima della figura, così la regola `.pdk-tr ~ .ico` la alza.
    expect(penTrace?.nextElementSibling?.tagName.toLowerCase()).toBe("svg");
    // Le altre punte non ne hanno.
    expect(stage.querySelector('[data-pdk="eraser"] .pdk-tr')).toBeNull();

    pen = "#d2332b";
    pc.paint();
    expect(stage.querySelectorAll('[data-pdk="pen"] .pdk-tr')).toHaveLength(1);
    expect(stage.querySelector<SVGSVGElement>('[data-pdk="pen"] .pdk-tr')?.style.getPropertyValue("--c")).toBe("#d2332b");
    life.close();
  });

  it("ripiegata, un secondo clic sulla nota mostrata apre la famiglia e non cambia strumento", () => {
    const stage = document.createElement("div");
    Object.defineProperty(stage, "clientWidth", { value: 200 });
    document.body.append(stage);
    const life = openLifetime();
    const onTool = vi.fn();
    const pc = mountPenCase({
      stage,
      text: penCaseText(),
      read: () => ({
        tool: "note",
        nav: "hand",
        shape: "rect",
        side: "basso",
        penKind: "ballpoint",
        color: null,
        width: null,
        group: "note",
        canUndo: false,
        canRedo: false,
        writable: true,
      }),
      onTool,
      onSide: () => {},
      onPenKind: () => {},
      onColor: () => {},
      onWidth: () => {},
      onUndo: () => {},
      onRedo: () => {},
      life,
    });
    pc.show(true);
    stage.querySelector<HTMLButtonElement>('[data-pdk="shape"]')!.click();
    expect(onTool).not.toHaveBeenCalled();
    expect(stage.querySelector('.pdk-pop[data-kind="family-shape"]')).not.toBeNull();
    life.close();
  });
});
