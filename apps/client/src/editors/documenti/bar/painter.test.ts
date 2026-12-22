// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DxPartContext, DxStateValue } from "../context";
import type { DocSelection } from "../engine/protocol";
import { createPainter } from "./painter";

const sel = (from: number, to: number): DocSelection =>
  ({ anchor: { story: "body", path: [0], off: from }, focus: { story: "body", path: [0], off: to } }) as unknown as DocSelection;

const closers: (() => void)[] = [];

function setup(copies = true) {
  const root = document.createElement("div");
  const stage = document.createElement("div");
  root.append(stage);
  document.body.append(root);
  const pane = new Set<() => void>();
  const states = new Set<() => void>();
  let now = sel(0, 4);
  let editable = true;
  const run = vi.fn(async (command: string) => command !== "edit.copyFormat" || copies);
  const changed = vi.fn();
  const ctx = {
    layers: { root, stage },
    keys: { depth: () => 0 },
    pane: { selection: () => now, subscribe: (l: () => void) => (pane.add(l), () => pane.delete(l)) },
    state: { get: () => ({ selectedObject: null }) as DxStateValue, subscribe: (l: () => void) => (states.add(l), () => states.delete(l)) },
  } as unknown as DxPartContext;
  const painter = createPainter(ctx, { editable: () => editable, run, changed });
  closers.push(() => {
    painter.dispose();
    root.remove();
  });
  return {
    painter,
    run,
    changed,
    stage,
    root,
    pasted: () => run.mock.calls.filter(([command]) => command === "edit.pasteFormat").length,
    select(next: DocSelection) {
      now = next;
      for (const l of pane) l();
    },
    lock() {
      editable = false;
      for (const l of states) l();
    },
    async arm() {
      painter.toggle();
      await vi.advanceTimersByTimeAsync(0);
    },
    settle: () => vi.advanceTimersByTimeAsync(200),
  };
}

describe("copia formato", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    for (const close of closers.splice(0)) close();
    vi.useRealTimers();
  });

  it("dà l'aspetto preso alla prossima scelta, una volta sola", async () => {
    const t = setup();
    await t.arm();
    expect(t.painter.armed()).toBe(true);
    expect(t.run).toHaveBeenCalledWith("edit.copyFormat", undefined, { stay: true });
    await t.settle();
    t.select(sel(6, 6));
    await t.settle();
    expect(t.pasted()).toBe(0);
    t.select(sel(6, 9));
    await t.settle();
    expect(t.pasted()).toBe(1);
    expect(t.painter.armed()).toBe(false);
    t.select(sel(10, 12));
    await t.settle();
    expect(t.pasted()).toBe(1);
  });

  it("aspetta la fine del trascinamento e del Maiusc", async () => {
    const t = setup();
    await t.arm();
    t.stage.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    t.select(sel(6, 7));
    await t.settle();
    expect(t.pasted()).toBe(0);
    document.dispatchEvent(new Event("pointerup"));
    // L'ultimo passo del motore arriva dopo il rilascio.
    await vi.advanceTimersByTimeAsync(60);
    t.select(sel(6, 12));
    await vi.advanceTimersByTimeAsync(60);
    expect(t.pasted()).toBe(0);
    await t.settle();
    expect(t.pasted()).toBe(1);

    await t.arm();
    t.root.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true }));
    t.select(sel(20, 21));
    await t.settle();
    expect(t.pasted()).toBe(1);
    document.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift", shiftKey: false }));
    await t.settle();
    expect(t.pasted()).toBe(2);
  });

  it("si posa con un secondo tocco, con Esc e quando non si scrive più", async () => {
    const t = setup();
    await t.arm();
    t.painter.toggle();
    expect(t.painter.armed()).toBe(false);

    await t.arm();
    const heard = vi.fn();
    t.root.addEventListener("keydown", heard);
    t.stage.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(t.painter.armed()).toBe(false);
    expect(heard).not.toHaveBeenCalled();

    await t.arm();
    t.lock();
    expect(t.painter.armed()).toBe(false);
    t.select(sel(6, 9));
    await t.settle();
    expect(t.pasted()).toBe(0);
  });

  it("non resta in mano se il motore non ha preso l'aspetto", async () => {
    const t = setup(false);
    await t.arm();
    expect(t.painter.armed()).toBe(false);
  });
});
