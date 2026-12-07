// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { openRotateDialog, parseRotateAngle, stepRotateAngle } from "./ruota";

describe("spatial/chrome/ruota (Piano 8 T15)", () => {
  it("gestisce passi di 15°, virgola decimale, 0° senza passo, Invio, Esc col fuoco e delega nel Completo", () => {
    expect(parseRotateAngle("45,5°", 90)).toBe(45.5);
    expect(parseRotateAngle("abc", 90)).toBe(90);
    expect(stepRotateAngle(90, -15)).toBe(75);

    const host = document.createElement("div");
    const trigger = document.createElement("button");
    document.body.append(host, trigger);

    // Nel Completo delega subito al motore
    const fullCb = vi.fn();
    const simpleCb = vi.fn();
    expect(
      openRotateDialog({
        host,
        returnFocus: trigger,
        workspace: "full",
        onRotateSimple: simpleCb,
        onRotateFull: fullCb,
      }),
    ).toBeNull();
    expect(fullCb).toHaveBeenCalledTimes(1);

    // Nel Semplice: passo +15° -> 105°, poi virgola 22,5° + Invio
    const dlg = openRotateDialog({
      host,
      returnFocus: trigger,
      workspace: "simple",
      onRotateSimple: simpleCb,
    })!;
    expect(dlg).not.toBeNull();
    dlg.el.querySelector<HTMLButtonElement>('[data-d="15"]')!.click();
    const inp = dlg.el.querySelector<HTMLInputElement>("input")!;
    expect(inp.value).toBe("105°");
    inp.value = "22,5";
    inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(simpleCb).toHaveBeenCalledWith(22.5);
    expect(host.querySelector(".draw-ruota")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // 0° non applica alcun passo; Esc chiude e rende il fuoco
    simpleCb.mockClear();
    const dlg2 = openRotateDialog({
      host,
      returnFocus: trigger,
      initialDeg: 0,
      onRotateSimple: simpleCb,
    })!;
    dlg2.el.querySelector<HTMLButtonElement>('[data-svzk="ok"]')!.click();
    expect(simpleCb).not.toHaveBeenCalled();

    const dlg3 = openRotateDialog({
      host,
      returnFocus: trigger,
      onRotateSimple: simpleCb,
    })!;
    dlg3.el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.querySelector(".draw-ruota")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    host.remove();
    trigger.remove();
  });
});
