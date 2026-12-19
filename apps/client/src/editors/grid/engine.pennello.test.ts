// @vitest-environment happy-dom
// Il pennello del foglio (`engine-pennello.ts`): prende il formato della cella
// attiva e lo posa una volta sulla prossima selezione col puntatore.
import { afterEach, describe, expect, it } from "vitest";
import { settle, workbookHost, workbookMounted } from "./test-support";

const PASTE = "fub.pasteFrom";

async function mounted(options: Parameters<typeof workbookHost>[0] = {}) {
  const grid = workbookHost(options);
  const painted: boolean[] = [];
  const bench = await workbookMounted(grid, "", undefined, { onPaint: (on) => painted.push(on) });
  const root = bench.host.querySelector<HTMLElement>(".grid-surface")!;
  const send = (target: EventTarget, type: string, x: number, y: number, pointerType = "mouse") =>
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y,
    }));
  const inside = (row: number, column: number) => {
    const element = bench.cell(row, column)!;
    return { x: parseFloat(element.style.left) + 8, y: parseFloat(element.parentElement!.style.top) + parseFloat(element.style.top) + 8 };
  };
  /// Premere una cella e rilasciare, sulla stessa o su un'altra.
  const pick = (from: readonly [number, number], to = from, pointerType = "mouse") => {
    const start = inside(...from);
    const end = inside(...to);
    send(bench.cell(...from)!, "pointerdown", start.x, start.y, pointerType);
    if (to !== from) send(bench.viewport, "pointermove", end.x, end.y, pointerType);
    send(bench.viewport, "pointerup", end.x, end.y, pointerType);
  };
  const key = (name: string, extra: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...extra });
    bench.viewport.dispatchEvent(event);
    return event;
  };
  const pastes = () => grid.given.filter((request) => request.command.id === PASTE).map((request) => request.command);
  return { ...bench, grid, root, painted, pick, key, pastes };
}

describe("il pennello", () => {
  afterEach(() => document.body.replaceChildren());

  it("posa il formato della cella attiva sulla selezione tirata, con un comando solo", async () => {
    const b = await mounted();
    b.pick([1, 1]);
    expect(b.engine.startPaint()).toBe(true);
    expect(b.root.hasAttribute("data-paint")).toBe(true);
    expect(b.engine.painting()).toBe(true);
    b.pick([2, 1], [3, 2]);
    await settle();
    expect(b.pastes()).toHaveLength(1);
    expect(JSON.parse(b.pastes()[0]!.params)).toEqual({ source: "B2", sourceSheet: "s1", what: "formats" });
    expect(b.pastes()[0]!.selection).toBe("B3:C4");
    expect(b.root.hasAttribute("data-paint")).toBe(false);
    expect(b.painted).toEqual([true, false]);
    // Una volta sola: la selezione dopo non posa più.
    b.pick([4, 1]);
    await settle();
    expect(b.pastes()).toHaveLength(1);
    b.engine.destroy();
  });

  it("posa anche col dito", async () => {
    const b = await mounted();
    b.pick([1, 1]);
    b.engine.startPaint();
    b.pick([2, 2], [2, 2], "touch");
    await settle();
    expect(b.pastes().map((command) => command.selection)).toEqual(["C3"]);
    b.engine.destroy();
  });

  it("una seconda richiesta lo spegne", async () => {
    const b = await mounted();
    b.engine.startPaint();
    expect(b.engine.startPaint()).toBe(false);
    b.pick([2, 1]);
    await settle();
    expect(b.pastes()).toHaveLength(0);
    b.engine.destroy();
  });

  it("le frecce con Maiusc non posano, Esc spegne e la copia di prima resta", async () => {
    const b = await mounted();
    b.pick([1, 1]);
    b.engine.startPaint();
    b.key("ArrowDown", { shiftKey: true });
    await settle();
    expect(b.pastes()).toHaveLength(0);
    expect(b.engine.painting()).toBe(true);
    expect(b.key("Escape").defaultPrevented).toBe(true);
    expect(b.engine.painting()).toBe(false);
    b.pick([2, 1]);
    await settle();
    expect(b.pastes()).toHaveLength(0);
    b.engine.destroy();
  });

  it("dopo aver posato, incolla mette ancora ciò che si era copiato", async () => {
    const b = await mounted();
    const copied = new Map<string, string>();
    const clip = (type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: { getData: (kind: string) => copied.get(kind) ?? "", setData: (kind: string, text: string) => { copied.set(kind, text); } },
      });
      b.viewport.dispatchEvent(event);
    };
    b.pick([1, 1]);
    clip("copy");
    b.pick([2, 2]);
    b.engine.startPaint();
    b.pick([3, 2]);
    await settle();
    b.pick([4, 1]);
    clip("paste");
    await settle();
    expect(b.pastes().map((command) => JSON.parse(command.params))).toEqual([
      { source: "C3", sourceSheet: "s1", what: "formats" },
      { source: "B2", sourceSheet: "s1", move: false },
    ]);
    b.engine.destroy();
  });

  it("non parte in sola lettura, e la sola lettura lo spegne", async () => {
    const b = await mounted();
    b.engine.startPaint();
    b.engine.setReadOnly(true);
    expect(b.engine.painting()).toBe(false);
    expect(b.root.hasAttribute("data-paint")).toBe(false);
    expect(b.engine.startPaint()).toBe(false);
    expect(b.painted).toEqual([true, false]);
    b.engine.destroy();
  });

  it("non parte dove la cartella non sa incollare i formati", async () => {
    const b = await mounted({ drop: [PASTE] });
    expect(b.engine.startPaint()).toBe(false);
    expect(b.painted).toEqual([]);
    b.engine.destroy();
  });

  it("chiudere il foglio lo spegne e lo dice", async () => {
    const b = await mounted();
    b.engine.startPaint();
    b.engine.destroy();
    expect(b.painted).toEqual([true, false]);
  });
});
