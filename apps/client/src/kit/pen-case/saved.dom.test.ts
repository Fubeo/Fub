// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { penCaseText } from "../../ui/astuccio-testi";
import { mountPenCase, type PenCaseSavedPen, type PenCaseSnapshot, type PenCaseTool } from "./pen-case";
import type { PenId } from "../../ink/pens";

afterEach(() => {
  document.body.replaceChildren();
});

/// Un astuccio con le penne salvate di `pens`, la penna in mano e le chiamate registrate.
function mount(pens: PenCaseSavedPen[], full = false) {
  const stage = document.createElement("div");
  document.body.append(stage);
  const life = openLifetime();
  const hand = { tool: "pen" as PenCaseTool, penKind: "ballpoint" as PenId };
  const onUseSaved = vi.fn((k: number) => {
    hand.tool = pens[k]!.pen === "highlighter" ? "hi" : "pen";
  });
  const onSave = vi.fn();
  const onUnsave = vi.fn((k: number) => {
    pens.splice(k, 1);
  });
  const read = (): PenCaseSnapshot => ({
    tool: hand.tool,
    nav: "hand",
    shape: "rect",
    side: "basso",
    penKind: hand.penKind,
    color: "#1c1f1e",
    width: 1.25,
    group: hand.tool === "pen" || hand.tool === "hi" ? hand.tool : null,
    canUndo: false,
    canRedo: false,
    writable: true,
    saved: { pens: [...pens], full },
  });
  const pc = mountPenCase({
    stage,
    text: penCaseText(),
    read,
    onTool: (t) => {
      hand.tool = t;
    },
    onSide: () => {},
    onPenKind: (k) => {
      hand.penKind = k;
    },
    onColor: () => {},
    onWidth: () => {},
    onUndo: () => {},
    onRedo: () => {},
    onUseSaved,
    onSave,
    onUnsave,
    life,
  });
  pc.show(true);
  const pop = (): HTMLElement | null => stage.querySelector('.pdk-pop[data-kind="style"]');
  const openStyle = (): void => {
    stage.querySelector<HTMLButtonElement>('[data-pdk="style"]')!.click();
  };
  return { stage, life, hand, pc, pop, openStyle, onUseSaved, onSave, onUnsave };
}

const pen = (p: PenId, color: string, width: number, pressed = false): PenCaseSavedPen => ({
  pen: p,
  color,
  width,
  name: `${p} ${color}, ${width} pt`,
  pressed,
});

describe("kit/pen-case: le penne salvate", () => {
  it("la finestrella della penna ha in fondo le penne salvate, con il campione, e «Salva questa penna»", () => {
    const m = mount([pen("fountain", "#1f6fd0", 1.75, true), pen("highlighter", "#a8ee9a", 12)]);
    m.openStyle();
    const row = m.pop()!.querySelector<HTMLElement>(".pdk-row.pdk-saved")!;
    expect(row.getAttribute("role")).toBe("group");
    expect(row.getAttribute("aria-label")).toBe(penCaseText().groupSaved);
    // L'ultima riga della finestrella.
    expect(row.nextElementSibling).toBeNull();
    const saved = [...row.querySelectorAll<HTMLButtonElement>("[data-saved]")];
    expect(saved.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    expect(saved[0]!.getAttribute("aria-label")).toBe("fountain #1f6fd0, 1.75 pt");
    expect(saved[0]!.getAttribute("aria-keyshortcuts")).toBe("Delete");
    const sw = saved[1]!.querySelector<SVGSVGElement>("svg.ink-sw")!;
    expect(sw.dataset.pen).toBe("highlighter");
    expect(sw.querySelector("path")!.getAttribute("d")).toMatch(/^M/);
    expect(sw.querySelector("path")!.getAttribute("fill")).toBe("#a8ee9a");
    const add = row.querySelector<HTMLButtonElement>(".pdk-add[data-save]")!;
    expect(add.getAttribute("aria-label")).toBe(penCaseText().savePen);
    expect(add.disabled).toBe(false);
    add.click();
    expect(m.onSave).toHaveBeenCalledTimes(1);
    // La finestrella resta aperta e il fuoco torna su «Salva questa penna».
    expect(m.pop()).not.toBeNull();
    expect(document.activeElement).toBe(m.pop()!.querySelector("[data-save]"));
    m.life.close();
  });

  it("con il massimo di penne salvate «Salva questa penna» è spento; senza penne salvate c'è solo lui", () => {
    const full = mount([pen("marker", "#d2332b", 3.5)], true);
    full.openStyle();
    expect(full.pop()!.querySelector<HTMLButtonElement>("[data-save]")!.disabled).toBe(true);
    full.life.close();
    document.body.replaceChildren();
    const none = mount([]);
    none.openStyle();
    const row = none.pop()!.querySelector(".pdk-saved")!;
    expect(row.querySelectorAll("button")).toHaveLength(1);
    none.life.close();
  });

  it("scegliere un tipo di penna lascia la finestrella aperta, col fuoco sul tipo scelto", () => {
    const m = mount([]);
    m.openStyle();
    m.pop()!.querySelector<HTMLButtonElement>('[data-pen="brush"]')!.click();
    expect(m.hand.penKind).toBe("brush");
    const pop = m.pop();
    expect(pop).not.toBeNull();
    expect(pop!.querySelector('[data-pen="brush"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(pop!.querySelector('[data-pen="brush"]'));
    m.life.close();
  });

  it("prendere una penna salvata la usa; se cambia l'attrezzo la finestrella si riapre per lui", () => {
    const m = mount([pen("fountain", "#1f6fd0", 1.75), pen("highlighter", "#a8ee9a", 12)]);
    m.openStyle();
    m.pop()!.querySelector<HTMLButtonElement>('[data-saved="0"]')!.click();
    expect(m.onUseSaved).toHaveBeenLastCalledWith(0);
    expect(document.activeElement).toBe(m.pop()!.querySelector('[data-saved="0"]'));
    m.pop()!.querySelector<HTMLButtonElement>('[data-saved="1"]')!.click();
    expect(m.onUseSaved).toHaveBeenLastCalledWith(1);
    expect(m.hand.tool).toBe("hi");
    // La finestrella è quella dell'evidenziatore: niente tipi di penna, e le penne salvate ancora lì.
    const pop = m.pop()!;
    expect(pop.querySelector(".pdk-kinds")).toBeNull();
    expect(pop.querySelectorAll("[data-saved]")).toHaveLength(2);
    expect(m.stage.querySelector('[data-pdk="hi"]')!.getAttribute("aria-pressed")).toBe("true");
    m.life.close();
  });

  it("Canc toglie la penna salvata col fuoco e porta il fuoco sulla successiva, poi su «Salva questa penna»", () => {
    const m = mount([pen("fountain", "#1f6fd0", 1.75), pen("marker", "#d2332b", 3.5)]);
    m.openStyle();
    const first = m.pop()!.querySelector<HTMLButtonElement>('[data-saved="1"]')!;
    first.focus();
    first.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    expect(m.onUnsave).toHaveBeenLastCalledWith(1);
    expect(document.activeElement).toBe(m.pop()!.querySelector('[data-saved="0"]'));
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
    expect(m.onUnsave).toHaveBeenLastCalledWith(0);
    expect(m.pop()!.querySelector("[data-saved]")).toBeNull();
    expect(document.activeElement).toBe(m.pop()!.querySelector("[data-save]"));
    m.life.close();
  });

  it("il tasto destro su una penna salvata apre il menu che la toglie, e il menu non chiude la finestrella", () => {
    const m = mount([pen("fountain", "#1f6fd0", 1.75)]);
    m.openStyle();
    const b = m.pop()!.querySelector<HTMLButtonElement>('[data-saved="0"]')!;
    b.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu.getAttribute("aria-label")).toBe(penCaseText().savedPen);
    const item = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.includes(penCaseText().unsavePen))!;
    item.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(m.pop()).not.toBeNull();
    item.click();
    expect(m.onUnsave).toHaveBeenLastCalledWith(0);
    expect(m.pop()).not.toBeNull();
    m.life.close();
  });

  it("fuori dalla penna e dall'evidenziatore la finestrella non ha penne salvate", () => {
    const m = mount([pen("fountain", "#1f6fd0", 1.75)]);
    m.hand.tool = "note";
    m.pc.paint();
    m.stage.querySelector<HTMLButtonElement>('[data-pdk="style"]')!.click();
    expect(m.pop()?.querySelector(".pdk-saved") ?? null).toBeNull();
    m.life.close();
  });
});
