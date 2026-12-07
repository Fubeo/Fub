// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { GRID_STEPS, nextGridStep, openPiuSheet } from "./piu";

describe("foglio Spazio di lavoro, griglia e guide (Piano 8 T10)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("nextGridStep scorre i passi della griglia entro i limiti", () => {
    expect(nextGridStep(20, 1)).toBe(25);
    expect(nextGridStep(20, -1)).toBe(16);
    expect(nextGridStep(GRID_STEPS[0]!, -1)).toBe(GRID_STEPS[0]);
    expect(nextGridStep(GRID_STEPS[GRID_STEPS.length - 1]!, 1)).toBe(GRID_STEPS[GRID_STEPS.length - 1]);
  });

  it("cambia spazio di lavoro, interruttori, passo e azioni sblocca/mostra tutto", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const onWorkspace = vi.fn();
    const onToggleGrid = vi.fn();
    const onToggleSnap = vi.fn();
    const onToggleGuides = vi.fn();
    const onToggleOutline = vi.fn();
    const onStep = vi.fn();
    const onUnlockAll = vi.fn();
    const onShowAll = vi.fn();

    const sheet = openPiuSheet({
      anchor,
      state: () => ({
        workspace: "simple",
        gridShown: false,
        snap: true,
        guides: true,
        outline: false,
        step: 20,
        lockedCount: 2,
        hiddenCount: 1,
      }),
      onWorkspace,
      onToggleGrid,
      onToggleSnap,
      onToggleGuides,
      onToggleOutline,
      onStep,
      onUnlockAll,
      onShowAll,
    });

    const segBtns = Array.from(sheet.element.querySelectorAll<HTMLButtonElement>(".segm button"));
    expect(segBtns).toHaveLength(2);
    segBtns[1]!.click();
    expect(onWorkspace).toHaveBeenCalledWith("full");

    const switches = Array.from(sheet.element.querySelectorAll<HTMLInputElement>('input[role="switch"]'));
    switches[0]!.click();
    expect(onToggleGrid).toHaveBeenCalledWith(true);

    const stepBtns = Array.from(sheet.element.querySelectorAll<HTMLButtonElement>(".draw-piu-step-b"));
    stepBtns[1]!.click();
    expect(onStep).toHaveBeenCalledWith(25);

    const acts = Array.from(sheet.element.querySelectorAll<HTMLButtonElement>(".draw-piu-act"));
    expect(acts).toHaveLength(2);
    acts[0]!.click();
    expect(onUnlockAll).toHaveBeenCalledTimes(1);
  });
});
