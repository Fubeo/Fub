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

    const stepBtns = Array.from(sheet.element.querySelectorAll<HTMLButtonElement>(".draw-piu-step .setting-step-btn"));
    stepBtns[1]!.click();
    expect(onStep).toHaveBeenCalledWith(25);
    expect(sheet.element.querySelector(".draw-piu-step output")?.textContent).toBe("25");

    const acts = Array.from(sheet.element.querySelectorAll<HTMLButtonElement>(".draw-piu-act"));
    expect(acts).toHaveLength(2);
    acts[0]!.click();
    expect(onUnlockAll).toHaveBeenCalledTimes(1);
  });

  it("ai capi del passo il pulsante resta col fuoco, dice che è spento e non cambia niente; senza oggetti bloccati o nascosti le azioni non ci sono", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const onStep = vi.fn();
    const sheet = openPiuSheet({
      anchor,
      state: () => ({ workspace: "full", gridShown: true, snap: false, guides: false, outline: false, step: 100, lockedCount: 0, hiddenCount: 0 }),
      onWorkspace: vi.fn(),
      onToggleGrid: vi.fn(),
      onToggleSnap: vi.fn(),
      onToggleGuides: vi.fn(),
      onToggleOutline: vi.fn(),
      onStep,
      onUnlockAll: vi.fn(),
      onShowAll: vi.fn(),
    });
    const [minus, plus] = Array.from(sheet.element.querySelectorAll<HTMLButtonElement>(".draw-piu-step .setting-step-btn"));
    expect(plus!.disabled).toBe(false);
    expect(plus!.getAttribute("aria-disabled")).toBe("true");
    expect(minus!.getAttribute("aria-disabled")).toBe("false");
    plus!.click();
    expect(onStep).not.toHaveBeenCalled();
    minus!.click();
    expect(onStep).toHaveBeenCalledWith(50);
    expect(sheet.element.querySelectorAll(".draw-piu-act")).toHaveLength(0);
    sheet.close();
  });
});
