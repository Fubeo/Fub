// @vitest-environment happy-dom
// Prove per `grafo/chart.ts` (T10): mount/unmount idempotenti, cleanup completo, posizioni ricordate,
// unpinAll, cambio data-theme, setMode("esplora") e cadenza di meter (>= 250 ms).
import { afterEach, describe, expect, it } from "vitest";
import { fitOf, graphBounds, scaleCameraForWidth } from "./camera";
import { createGrafoChart, type ChartMeter, type GrafoChartEvents, type GraphLayout } from "./chart";
import { loadConf } from "./config";
import { attachGraphGestures } from "./gestures";
import type { GraphPayload } from "./payload";
import { openLifetime } from "../ui/lifetime";

function makePayload(nodes = ["a.md", "b.md", "c.md"]): GraphPayload {
  return {
    nodes,
    edges: nodes.length >= 2 ? [{ from: nodes[0]!, to: nodes[1]! }] : [],
    groups: { "a.md": "Note", "b.md": "Note", "c.md": "Diario" },
    tags: new Set(),
    missing: new Set(),
    assets: new Set(),
    modified: {},
    local: null,
    filter: {
      showOrphans: true,
      showAttachments: false,
      showTags: false,
      showMissing: false,
    },
    groupBy: "folder",
    query: "",
    queryInvalid: false,
    groupQueries: [],
  };
}

function makeStage(width = 800, height = 600): HTMLDivElement & { size: { width: number; height: number } } {
  const size = { width, height };
  const stage = Object.assign(document.createElement("div"), { size });
  stage.getBoundingClientRect = () =>
    ({
      width: size.width,
      height: size.height,
      top: 0,
      left: 0,
      right: size.width,
      bottom: size.height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  document.body.append(stage);
  return stage;
}

function makeEvents() {
  const log = {
    say: [] as string[],
    count: [] as { notes: number; links: number }[],
    groups: [] as (readonly string[])[],
    phase: [] as string[],
    meter: [] as ChartMeter[],
    select: [] as (string | null)[],
    pins: [] as number[],
    pick: [] as { id: string; beside: boolean }[],
    focus: [] as (string | null)[],
  };
  const events: GrafoChartEvents = {
    say: (text) => log.say.push(text),
    count: (c) => log.count.push(c),
    groups: (names) => log.groups.push(names),
    phase: (p) => log.phase.push(p),
    meter: (m) => log.meter.push(m),
    select: (id) => log.select.push(id),
    pins: (n) => log.pins.push(n),
    pick: (node, beside) => log.pick.push({ id: node.id, beside }),
    focus: (id) => log.focus.push(id),
  };
  return { events, log };
}

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.style.cssText = "";
});

describe("grafo/chart", () => {
  it("dice la nota a fuoco quando le frecce la cambiano e quando il grafo perde il fuoco, una volta sola", () => {
    const { events, log } = makeEvents();
    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events,
      schedule: () => 1,
      cancel: () => {},
    });
    const stage = makeStage();
    chart.mount(stage);
    chart.setData(makePayload(["a.md", "b.md"]));
    const w = chart.state().w;
    w.x[0] = 0;
    w.y[0] = 0;
    w.x[1] = 80;
    w.y[1] = 0;
    const life = openLifetime();
    attachGraphGestures({ stage, chart }, life);
    const press = (key: string) => stage.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    press("ArrowRight");
    press("ArrowRight");
    press("+");
    expect(log.focus).toEqual(["a.md", "b.md"]);
    stage.dispatchEvent(new FocusEvent("blur"));
    expect(log.focus).toEqual(["a.md", "b.md", null]);
    life.close();
    chart.unmount();
  });

  it("mount e unmount sono idempotenti e dopo unmount non restano frame né canvas", () => {
    const { events } = makeEvents();
    const pending = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events,
      clock: () => 1000,
      schedule: (cb) => {
        const id = nextId++;
        pending.set(id, cb);
        return id;
      },
      cancel: (id) => {
        pending.delete(id);
      },
    });

    const stage = makeStage();
    chart.mount(stage);
    chart.mount(stage);
    expect(stage.querySelectorAll("canvas.graph-bg").length).toBe(1);
    expect(stage.querySelectorAll("canvas.graph-main").length).toBe(1);

    chart.setData(makePayload());
    expect(pending.size).toBe(1);

    chart.unmount();
    chart.unmount();
    expect(pending.size).toBe(0);
    expect(stage.querySelectorAll("canvas").length).toBe(0);
  });

  it("setData con le stesse note mantiene le posizioni", () => {
    const { events } = makeEvents();
    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events,
      schedule: () => 1,
      cancel: () => {},
    });
    const stage = makeStage();
    chart.mount(stage);
    const p = makePayload();
    chart.setData(p);
    const st = chart.state();
    st.w.x[0] = 123.5;
    st.w.y[0] = -77.25;

    chart.setData(makePayload());
    expect(chart.state().w.x[0]).toBeCloseTo(123.5, 4);
    expect(chart.state().w.y[0]).toBeCloseTo(-77.25, 4);
    chart.unmount();
  });

  it("unpinAll rende gli id liberati e porta pins a 0", () => {
    const { events, log } = makeEvents();
    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events,
      schedule: () => 1,
      cancel: () => {},
    });
    chart.mount(makeStage());
    chart.setData(makePayload());
    chart.pin("a.md", true);
    chart.pin("b.md", true);
    expect(log.pins[log.pins.length - 1]).toBe(2);

    const freed = chart.unpinAll();
    expect(freed.sort()).toEqual(["a.md", "b.md"]);
    expect(log.pins[log.pins.length - 1]).toBe(0);
    expect(chart.state().pins.size).toBe(0);
    chart.unmount();
  });

  it("cambio di data-theme svuota gli stampini solo quando i colori cambiano", async () => {
    const { events } = makeEvents();
    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events,
      schedule: () => 1,
      cancel: () => {},
    });
    chart.mount(makeStage());
    const dummyCanvas = document.createElement("canvas");
    chart.state().sprites.set("k", { cv: dummyCanvas, pad: 4, size: 16 });

    // Stessi colori: gli stampini restano.
    document.documentElement.setAttribute("data-theme", "same");
    await Promise.resolve();
    expect(chart.state().sprites.size).toBe(1);

    // Cambiano i colori del tema: gli stampini si svuotano.
    document.documentElement.style.setProperty("--accent", "#ff0055");
    document.documentElement.setAttribute("data-theme", "other");
    await Promise.resolve();
    expect(chart.state().sprites.size).toBe(0);
    chart.unmount();
  });

  it("setMode('esplora') toglie selezione, strumento e pausa", () => {
    const { events, log } = makeEvents();
    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events,
      schedule: () => 1,
      cancel: () => {},
    });
    chart.mount(makeStage());
    chart.setData(makePayload());
    chart.setMode("modifica");
    chart.select("a.md");
    chart.setTool("magnet");
    chart.setPaused(true);

    chart.setMode("esplora");
    expect(chart.state().sel).toBe(-1);
    expect(chart.state().tool).toBe("hand");
    expect(chart.state().paused).toBe(false);
    expect(log.select[log.select.length - 1]).toBeNull();
    chart.unmount();
  });

  it("meter non parte più spesso di ogni 250 ms durante i fotogrammi continui", () => {
    const { events, log } = makeEvents();
    const queue: FrameRequestCallback[] = [];
    let now = 1000;
    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events,
      clock: () => now,
      schedule: (cb) => {
        queue.push(cb);
        return 1;
      },
      cancel: () => {
        queue.length = 0;
      },
    });
    chart.mount(makeStage());
    chart.setData(makePayload());
    chart.warm();

    // 10 fotogrammi da 16 ms = 160 ms (< 250 ms): meter deve partire al più 1 volta (il primo).
    for (let i = 0; i < 10 && queue.length > 0; i++) {
      now += 16;
      const cb = queue.shift()!;
      cb(now);
    }
    expect(log.meter.length).toBe(1);

    // Oltre i 250 ms ne arriva un altro.
    for (let i = 0; i < 12 && queue.length > 0; i++) {
      now += 16;
      const cb = queue.shift()!;
      cb(now);
    }
    expect(log.meter.length).toBeGreaterThanOrEqual(2);
    chart.unmount();
  });

  it("payload vuoto dà count { notes: 0, links: 0 } e non crasha", () => {
    const { events, log } = makeEvents();
    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events,
      schedule: () => 1,
      cancel: () => {},
    });
    chart.mount(makeStage());
    chart.setData(makePayload([]));
    expect(log.count[log.count.length - 1]).toEqual({ notes: 0, links: 0 });
    expect(chart.nodeCount()).toBe(0);
    chart.unmount();
  });

  it("finché segue il grafo, la camera si riadatta a ogni misura nuova del palco", () => {
    // La legenda e la barra si montano dopo i dati e tolgono altezza al palco:
    // la vista deve dipendere dalla misura finale, non da quella di allora.
    const { events } = makeEvents();
    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events,
      schedule: () => 1,
      cancel: () => {},
    });
    const stage = makeStage(800, 600);
    chart.mount(stage);
    chart.setData(makePayload());
    stage.size.height = 520;
    chart.resize();
    const st = chart.state();
    expect(st.cam).toEqual(fitOf(graphBounds(st, st.path), 800, 520));
    stage.size.width = 640;
    chart.resize();
    expect(chart.state().cam).toEqual(fitOf(graphBounds(st, st.path), 640, 520));
    chart.unmount();
  });

  it("spostata a mano, la camera tiene il suo ingrandimento in proporzione alla larghezza", () => {
    const { events } = makeEvents();
    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events,
      schedule: () => 1,
      cancel: () => {},
    });
    const stage = makeStage(800, 600);
    chart.mount(stage);
    chart.setData(makePayload());
    chart.zoomBy(1.5);
    const before = { ...chart.state().cam };
    stage.size.height = 520;
    chart.resize();
    expect(chart.state().cam).toEqual(before);
    stage.size.width = 640;
    chart.resize();
    expect(chart.state().cam).toEqual(scaleCameraForWidth(before, 800, 640));
    chart.unmount();
  });

  it("un grafo rimontato col layout di prima tiene i nodi al loro posto e quelli fissati fissi", () => {
    const make = (layout?: GraphLayout) => {
      const { events } = makeEvents();
      const chart = createGrafoChart({
        conf: loadConf({ getItem: () => null, setItem: () => {} }),
        events,
        schedule: () => 1,
        cancel: () => {},
        layout,
      });
      chart.mount(makeStage());
      chart.setData(makePayload());
      return chart;
    };
    const first = make();
    first.pin("b.md", true);
    const left = first.snapshot();
    first.unmount();

    const again = make(left);
    const s = again.state();
    expect([...s.pins]).toEqual(["b.md"]);
    expect(s.w.fixed[s.idx.get("b.md")!]).toBe(1);
    expect(s.w.fixed[s.idx.get("a.md")!]).toBe(0);
    expect(again.snapshot().at.get("b.md")).toEqual(left.at.get("b.md"));
    expect(again.unpinAll()).toEqual(["b.md"]);
    expect([...left.pins]).toEqual(["b.md"]);
    again.unmount();
  });
});
