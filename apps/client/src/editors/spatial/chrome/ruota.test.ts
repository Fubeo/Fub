// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../ui/lifetime";
import { KEPT_HISTORY, pressFieldHistory } from "../../../ui/field-history-test-support";
import { formatRotateAngle, openRotateDialog, parseRotateAngle, rotateDialogSpot, stepRotateAngle } from "./ruota";

const press = (target: Element, key: string): void => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
};

describe("spatial/chrome/ruota (Piano 8 T15)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("legge l'angolo con la virgola o il punto, e un testo che non è un numero lascia quello di prima", () => {
    expect(parseRotateAngle("45,5°", 90)).toBe(45.5);
    expect(parseRotateAngle(" -30 ", 90)).toBe(-30);
    expect(parseRotateAngle("abc", 90)).toBe(90);
    expect(parseRotateAngle("", 90)).toBe(90);
    expect(formatRotateAngle(22.5)).toBe("22,5°");
    expect(stepRotateAngle(90, -15)).toBe(75);
    // In inglese il separatore è il punto.
    vi.stubGlobal("navigator", { language: "en-US" });
    expect(formatRotateAngle(22.5)).toBe("22.5°");
    vi.unstubAllGlobals();
  });

  it("sta in mezzo alla tavola, a poco più di un quarto dell'altezza (svzPlace)", () => {
    expect(rotateDialogSpot({ width: 800, height: 600 }, { width: 288, height: 160 })).toEqual({ x: 256, y: 123 });
    expect(rotateDialogSpot({ width: 200, height: 100 }, { width: 288, height: 160 })).toEqual({ x: 8, y: 8 });
  });

  it("i passi di 15°, poi Invio gira dell'angolo scritto e rende il fuoco", () => {
    const host = document.createElement("div");
    const trigger = document.createElement("button");
    document.body.append(host, trigger);
    const onRotate = vi.fn();
    const dlg = openRotateDialog({ host, returnFocus: trigger, onRotate });
    expect(dlg.el.getAttribute("role")).toBe("dialog");
    expect(pressFieldHistory(dlg.el.querySelector("input")!)).toEqual(KEPT_HISTORY);
    expect(dlg.el.textContent).toContain("Attorno al centro di ciò che hai scelto");
    expect([...dlg.el.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual(["[", "]", "{", "}"]);
    const input = dlg.el.querySelector<HTMLInputElement>("input")!;
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("90°");
    dlg.el.querySelectorAll<HTMLButtonElement>(".setting-step-btn")[1]!.click();
    expect(input.value).toBe("105°");
    input.value = "22,5";
    press(input, "Enter");
    expect(onRotate).toHaveBeenCalledExactlyOnceWith(22.5);
    expect(host.querySelector(".draw-ruota")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("Ruota di 0° non fa un passo; Esc e Annulla chiudono senza girare", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onRotate = vi.fn();
    let dlg = openRotateDialog({ host, onRotate });
    dlg.el.querySelector<HTMLInputElement>("input")!.value = "0";
    dlg.el.querySelector<HTMLButtonElement>('[data-ruota="ok"]')!.click();
    dlg = openRotateDialog({ host, onRotate });
    press(dlg.el.querySelector("input")!, "Escape");
    expect(host.querySelector(".draw-ruota")).toBeNull();
    dlg = openRotateDialog({ host, onRotate });
    dlg.el.querySelector<HTMLButtonElement>('[data-ruota="no"]')!.click();
    expect(onRotate).not.toHaveBeenCalled();
    expect(host.querySelector(".draw-ruota")).toBeNull();
  });

  it("un clic fuori la chiude, uno dentro no; la vita di chi l'ha aperta la porta via", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const life = openLifetime();
    const dlg = openRotateDialog({ host, onRotate: vi.fn(), lifetime: life });
    dlg.el.querySelector("input")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(host.querySelector(".draw-ruota")).not.toBeNull();
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(host.querySelector(".draw-ruota")).toBeNull();
    openRotateDialog({ host, onRotate: vi.fn(), lifetime: life });
    life.close();
    expect(host.querySelector(".draw-ruota")).toBeNull();
  });
});
