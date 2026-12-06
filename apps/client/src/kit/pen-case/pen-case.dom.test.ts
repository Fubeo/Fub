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
});
