// @vitest-environment happy-dom
// Prove per `grafo/gestures.ts` e `grafo/tools.ts` (T17).
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../ui/lifetime";
import { buildGraph } from "./build";
import type { GrafoChart } from "./chart";
import { loadConf } from "./config";
import { attachGraphGestures } from "./gestures";
import type { GraphPayload } from "./payload";
import { createGraphState } from "./state";

function makePayload(nodes = ["a.md", "b.md"]): GraphPayload {
  return {
    nodes,
    edges: nodes.length >= 2 ? [{ from: nodes[0]!, to: nodes[1]! }] : [],
    groups: {},
    tags: new Set(),
    missing: new Set(),
    assets: new Set(),
    modified: {},
    local: null,
    filter: { showOrphans: true, showAttachments: false, showTags: false, showMissing: false },
    groupBy: "folder",
    query: "",
    queryInvalid: false,
    groupQueries: [],
  };
}

function setup(nodes = ["a.md", "b.md"]) {
  const conf = loadConf({ getItem: () => null, setItem: () => {} });
  const state = createGraphState(conf);
  state.W = 400;
  state.H = 300;
  state.cam = { x: 0, y: 0, k: 1 };
  const built = buildGraph(makePayload(nodes), { conf, load: 0, shuffle: 0, pos: new Map(), pins: new Set() });
  state.w = built.w;
  state.meta = built.meta;
  state.idx = built.idx;
  state.adjO = built.adjO;
  state.adjE = built.adjE;
  state.a = built.a;
  state.wv = new Float32Array(built.w.n);
  if (built.w.n >= 2) {
    // Nodo 0 al centro schermo (200, 150), nodo 1 a destra (280, 150)
    state.w.x[0] = 0;
    state.w.y[0] = 0;
    state.w.x[1] = 80;
    state.w.y[1] = 0;
  }

  const stage = document.createElement("div");
  stage.tabIndex = 0;
  stage.getBoundingClientRect = () =>
    ({ width: 400, height: 300, left: 0, top: 0, right: 400, bottom: 300, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  document.body.append(stage);

  const calls = {
    pick: vi.fn(),
    select: vi.fn((id: string | null) => {
      state.sel = id !== null ? (state.idx.get(id) ?? -1) : -1;
    }),
    pin: vi.fn(),
    kick: vi.fn(),
    zoomBy: vi.fn(),
    fitAll: vi.fn(),
    refreshSay: vi.fn(),
    onPathTo: vi.fn(),
    onClearPath: vi.fn(() => true),
  };

  const chart = {
    state: () => state,
    pick: calls.pick,
    select: calls.select,
    pin: calls.pin,
    kick: calls.kick,
    zoomBy: calls.zoomBy,
    fitAll: calls.fitAll,
    refreshSay: calls.refreshSay,
  } as unknown as GrafoChart;

  const life = openLifetime();
  attachGraphGestures({ stage, chart, onPathTo: calls.onPathTo, onClearPath: calls.onClearPath }, life);
  return { stage, state, calls, life };
}

function pe(type: string, init: Partial<PointerEventInit> = {}): PointerEvent {
  return new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...init });
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("grafo/gestures", () => {
  it("clic (< 3 px) su un nodo chiama pick in Esplora e select in Modifica; Shift+clic chiama onPathTo; Ctrl+clic passa beside", () => {
    const { stage, state, calls, life } = setup();

    // Esplora: clic semplice
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150 }));
    stage.dispatchEvent(pe("pointermove", { clientX: 201, clientY: 150 }));
    stage.dispatchEvent(pe("pointerup", { clientX: 201, clientY: 150 }));
    expect(calls.pick).toHaveBeenCalledWith("a.md", false);

    // Esplora: Ctrl+clic
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150, ctrlKey: true }));
    stage.dispatchEvent(pe("pointerup", { clientX: 200, clientY: 150, ctrlKey: true }));
    expect(calls.pick).toHaveBeenCalledWith("a.md", true);

    // Esplora: Shift+clic
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150, shiftKey: true }));
    stage.dispatchEvent(pe("pointerup", { clientX: 200, clientY: 150, shiftKey: true }));
    expect(calls.onPathTo).toHaveBeenCalledWith(0);

    // Modifica: clic semplice seleziona
    state.mode = "modifica";
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150 }));
    stage.dispatchEvent(pe("pointerup", { clientX: 200, clientY: 150 }));
    expect(calls.select).toHaveBeenCalledWith("a.md");

    life.close();
  });

  it("trascinamento (>= 3 px): in Modifica fissa e seleziona, in Esplora lancia (spento col moto ridotto)", () => {
    const { stage, state, calls, life } = setup();
    const nowSpy = vi.spyOn(performance, "now");
    nowSpy.mockReturnValue(1000);
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150 }));
    nowSpy.mockReturnValue(1020);
    stage.dispatchEvent(pe("pointermove", { clientX: 240, clientY: 150 }));
    nowSpy.mockReturnValue(1025);
    stage.dispatchEvent(pe("pointerup", { clientX: 240, clientY: 150 }));
    expect(state.w.drag).toBe(-1);
    expect(state.w.vx[0]).toBeGreaterThan(0);

    // Moto ridotto: nessun lancio
    state.w.vx[0] = 0;
    state.reduced = true;
    nowSpy.mockReturnValue(2000);
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150 }));
    nowSpy.mockReturnValue(2020);
    stage.dispatchEvent(pe("pointermove", { clientX: 240, clientY: 150 }));
    nowSpy.mockReturnValue(2025);
    stage.dispatchEvent(pe("pointerup", { clientX: 240, clientY: 150 }));
    expect(state.w.vx[0]).toBe(0);

    // Modifica: trascinare seleziona ma NON fissa; doppio clic NON fissa; tasto centrale sul nodo fissa/libera
    state.mode = "modifica";
    state.reduced = false;
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150 }));
    stage.dispatchEvent(pe("pointermove", { clientX: 220, clientY: 150 }));
    stage.dispatchEvent(pe("pointerup", { clientX: 220, clientY: 150 }));
    expect(calls.pin).not.toHaveBeenCalled();
    expect(calls.select).toHaveBeenCalledWith("a.md");

    stage.dispatchEvent(new MouseEvent("dblclick", { clientX: 200, clientY: 150, bubbles: true }));
    expect(calls.pin).not.toHaveBeenCalled();

    // Tasto centrale (rotella) su un nodo in Modifica: pin/unpin + select
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150, button: 1 }));
    stage.dispatchEvent(pe("pointerup", { clientX: 200, clientY: 150, button: 1 }));
    expect(calls.pin).toHaveBeenCalledWith("a.md");
    expect(calls.select).toHaveBeenCalledWith("a.md");

    nowSpy.mockRestore();
    life.close();
  });

  it("ignora clic dentro .glegend o .gp-pill e pointercancel libera drag e tool", () => {
    const { stage, state, calls, life } = setup();
    const leg = document.createElement("div");
    leg.className = "glegend";
    stage.append(leg);
    leg.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150 }));
    leg.dispatchEvent(pe("pointerup", { clientX: 200, clientY: 150 }));
    expect(calls.pick).not.toHaveBeenCalled();

    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150 }));
    stage.dispatchEvent(pe("pointermove", { clientX: 220, clientY: 150 }));
    expect(state.w.drag).toBe(0);
    stage.dispatchEvent(pe("pointercancel"));
    expect(state.w.drag).toBe(-1);
    expect(state.w.tool).toBeNull();
    life.close();
  });

  it("wheel chiama preventDefault e scala attorno al punto (fattore diverso con ctrlKey)", () => {
    const { stage, calls, life } = setup();
    const w1 = new WheelEvent("wheel", { deltaY: -100, clientX: 120, clientY: 80, cancelable: true });
    stage.dispatchEvent(w1);
    expect(w1.defaultPrevented).toBe(true);
    const f1 = calls.zoomBy.mock.calls[0]![0] as number;

    const w2 = new WheelEvent("wheel", { deltaY: -100, clientX: 120, clientY: 80, cancelable: true });
    Object.defineProperty(w2, "ctrlKey", { value: true });
    stage.dispatchEvent(w2);
    const f2 = calls.zoomBy.mock.calls[1]![0] as number;
    expect(f2).toBeGreaterThan(f1);
    life.close();
  });

  it("strumenti wave e magnet, e tasto centrale fa pan anche con magnet", () => {
    const { stage, state, life } = setup();
    state.mode = "modifica";
    state.tool = "wave";
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150 }));
    expect(state.ripples.length).toBe(1);

    state.tool = "magnet";
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150 }));
    expect(state.w.tool?.kind).toBe("magnet");
    stage.dispatchEvent(pe("pointerup", { clientX: 200, clientY: 150 }));
    expect(state.w.tool).toBeNull();

    // Tasto centrale fa pan
    const camX = state.cam.x;
    stage.dispatchEvent(pe("pointerdown", { clientX: 200, clientY: 150, button: 1 }));
    stage.dispatchEvent(pe("pointermove", { clientX: 230, clientY: 150, button: 1 }));
    stage.dispatchEvent(pe("pointerup", { clientX: 230, clientY: 150, button: 1 }));
    expect(state.cam.x).toBeLessThan(camX);
    life.close();
  });

  it("tastiera: frecce, Enter, Shift+Enter, P, +, -, F, doppio Escape e lifetime.close", () => {
    const { stage, state, calls, life } = setup();
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", cancelable: true }));
    expect(state.focus).toBe(0);
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", cancelable: true }));
    expect(state.focus).toBe(1);

    // Invio su un pulsante sopra il grafo resta del pulsante.
    const button = document.createElement("button");
    stage.append(button);
    const onButton = new KeyboardEvent("keydown", { key: "Enter", cancelable: true, bubbles: true });
    button.dispatchEvent(onButton);
    expect(onButton.defaultPrevented).toBe(false);
    expect(calls.pick).not.toHaveBeenCalled();
    button.remove();

    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    expect(calls.pick).toHaveBeenCalledWith("b.md", false);

    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, cancelable: true }));
    expect(calls.onPathTo).toHaveBeenCalledWith(1);

    state.mode = "modifica";
    // Ctrl+Maiusc+P è la tavolozza dell'app: passa oltre il grafo.
    const palette = new KeyboardEvent("keydown", { key: "P", ctrlKey: true, shiftKey: true, cancelable: true });
    stage.dispatchEvent(palette);
    expect(palette.defaultPrevented).toBe(false);
    expect(calls.pin).not.toHaveBeenCalled();
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "p", cancelable: true }));
    expect(calls.pin).toHaveBeenCalledWith("b.md");

    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "+", cancelable: true }));
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "-", cancelable: true }));
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "f", cancelable: true }));
    expect(calls.zoomBy).toHaveBeenCalledTimes(2);
    expect(calls.fitAll).toHaveBeenCalledWith(true);

    // Primo Escape toglie focus/sel; secondo Escape chiama onClearPath
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    expect(state.focus).toBe(-1);
    expect(calls.onClearPath).not.toHaveBeenCalled();
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    expect(calls.onClearPath).toHaveBeenCalledTimes(1);

    // Dopo close nessun listener reagisce
    life.close();
    calls.fitAll.mockClear();
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "f", cancelable: true }));
    expect(calls.fitAll).not.toHaveBeenCalled();
  });
});
