// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChartMeter, GrafoChart } from "../grafo/chart";
import * as configMod from "../grafo/config";
import { loadConf, type GraphConf } from "../grafo/config";
import type { GraphState } from "../grafo/state";
import { setReducedMotionPreference } from "../theme/reduced-motion";
import { Lifetime } from "../ui/lifetime";
import * as notifyMod from "../ui/notify";
import type { GraphPaneEntry } from "./graph-pane";
import { createBenchLive, meterText } from "./graph-bench-live";

function makeFakeChart(conf: GraphConf) {
  const pins = new Set<string>(["Note/A.md", "Note/B.md"]);
  const state: Partial<GraphState> = {
    sel: -1,
    meta: [],
    pins,
    tool: "hand",
    paused: false,
    speed: 1,
    load: 0,
    asleep: false,
    C: {
      text: "#111",
      muted: "#666",
      line: "#ccc",
      edge: "#999",
      soft: "#ddd",
      accent: "#064",
      wash: "#ced",
      sheet: "#fff",
      chip: "#fff",
      node: "#777",
      g: ["#111", "#222", "#333", "#444", "#555", "#666", "#777", "#888"],
      dark: false,
      font: "system-ui",
    },
  };
  const chart = {
    setConf: vi.fn((next: GraphConf) => {
      conf = next;
    }),
    setTool: vi.fn((id: GraphState["tool"]) => {
      state.tool = id;
    }),
    setPaused: vi.fn((on: boolean) => {
      state.paused = on;
    }),
    step: vi.fn(),
    setSpeed: vi.fn((v: number) => {
      state.speed = v;
    }),
    setLoad: vi.fn((n: number) => {
      state.load = n;
    }),
    setMode: vi.fn((m: "esplora" | "modifica") => {
      if (m === "esplora") {
        state.sel = -1;
        state.tool = "hand";
        state.paused = false;
      }
    }),
    warm: vi.fn(),
    shuffle: vi.fn(),
    unpinAll: vi.fn(() => {
      const was = [...pins];
      pins.clear();
      return was;
    }),
    pin: vi.fn((id: string, on?: boolean) => {
      if (on === false) pins.delete(id);
      else pins.add(id);
    }),
    tryStyle: vi.fn(),
    resize: vi.fn(),
    kick: vi.fn(),
    pulse: vi.fn(() => ({ data: new Float32Array(16), at: 0 })),
    state: () => state as GraphState,
  };
  return { chart: chart as unknown as GrafoChart, spies: chart, state: state as GraphState, getConf: () => conf };
}

function makeFakePane(): GraphPaneEntry {
  return {
    host: document.createElement("div"),
    state: () => ({ mode: "esplora", count: null, say: "" }),
    update: vi.fn(),
    touch: vi.fn(),
    note: () => null,
    dispose: vi.fn(),
  };
}

describe("panels/graph-bench-live (Piano 5 T14)", () => {
  beforeEach(() => {
    setReducedMotionPreference(true);
    vi.stubGlobal("navigator", { language: "it-IT" });
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    setReducedMotionPreference(false);
    vi.restoreAllMocks();
  });

  it("salva su change ma non su preview, e salva il preview pendente al dispose", () => {
    const saveSpy = vi.spyOn(configMod, "saveConf").mockImplementation(() => {});
    const conf = loadConf({ getItem: () => null, setItem: () => {} });
    const fake = makeFakeChart(conf);
    const root = document.createElement("div");
    const stage = document.createElement("div");
    const meter = document.createElement("div");
    const life = new Lifetime();

    const live = createBenchLive({
      root,
      stage,
      meter,
      chart: fake.chart,
      pane: makeFakePane(),
      conf,
      open: vi.fn(),
      lifetime: life,
    });
    document.body.append(root, live.element);
    live.setMode("modifica");

    const range = live.element.querySelector<HTMLInputElement>('.knob[data-knob="spread"] input')!;
    range.value = "900";
    range.dispatchEvent(new Event("input", { bubbles: true }));
    expect(fake.spies.setConf).toHaveBeenCalled();
    expect(saveSpy).not.toHaveBeenCalled();

    // Dispose salva l'ultimo preview non ancora confermato
    live.dispose();
    expect(saveSpy).toHaveBeenCalledTimes(1);
  });

  it("unpinAll e reset aprono notify con Annulla e si ritirano al primo cambio di stato", () => {
    vi.spyOn(configMod, "saveConf").mockImplementation(() => {});
    const withdraw = vi.fn();
    let lastAction: { run: () => void; hint?: string; label: string } | undefined;
    const notifySpy = vi.spyOn(notifyMod, "notify").mockImplementation((_msg, _tone, act) => {
      lastAction = act && !Array.isArray(act) ? (act as { run: () => void; hint?: string; label: string }) : undefined;
      return { withdraw, rewrite: vi.fn() };
    });

    const conf = loadConf({ getItem: () => null, setItem: () => {} });
    const fake = makeFakeChart(conf);
    const life = new Lifetime();
    const live = createBenchLive({
      root: document.createElement("div"),
      stage: document.createElement("div"),
      meter: document.createElement("div"),
      chart: fake.chart,
      pane: makeFakePane(),
      conf,
      open: vi.fn(),
      lifetime: life,
    });
    document.body.append(live.element);
    live.setMode("modifica");

    // Libera i 2 nodi fermati
    live.element.querySelector<HTMLButtonElement>('[data-gact="unpin"]')!.click();
    expect(notifySpy).toHaveBeenCalledTimes(1);
    expect(lastAction?.label).toBe("Annulla");
    expect(fake.state.pins.size).toBe(0);

    // Annulla rimette i 2 pin
    lastAction!.run();
    expect(fake.spies.pin).toHaveBeenCalledWith("Note/A.md", true);
    expect(fake.spies.pin).toHaveBeenCalledWith("Note/B.md", true);

    // Modifica una manopola, poi Reimposta -> apre avviso; un successivo shuffle lo ritira
    const range = live.element.querySelector<HTMLInputElement>('.knob[data-knob="spread"] input')!;
    range.value = "850";
    range.dispatchEvent(new Event("change", { bubbles: true }));
    const modifiedSpread = fake.getConf().physics.spread;

    live.element.querySelector<HTMLButtonElement>('[data-reset]')!.click();
    expect(notifySpy).toHaveBeenCalledTimes(2);
    expect(fake.getConf().physics.spread).not.toBe(modifiedSpread);

    // Annulla ripristina la modifica
    lastAction!.run();
    expect(fake.getConf().physics.spread).toBe(modifiedSpread);

    // Un nuovo reset seguito da shuffle ritira l'avviso
    live.element.querySelector<HTMLButtonElement>('[data-reset]')!.click();
    live.element.querySelector<HTMLButtonElement>('[data-gact="shuffle"]')!.click();
    expect(withdraw).toHaveBeenCalled();

    live.dispose();
  });

  it("meterText formatta italiano/inglese e meter nasconde in Esplora senza load", () => {
    const sample: ChartMeter = {
      nodes: 120,
      links: 340,
      ms: 0.45,
      fps: 300,
      eco: 2,
      asleep: false,
      paused: true,
      alive: true,
    };
    const itText = meterText(sample);
    expect(itText).toContain("120 nodi");
    expect(itText).toContain("340 legami");
    expect(itText).toContain("240 fot/s");
    expect(itText).toContain("risparmio 2");
    expect(itText).toContain("in pausa");

    const asleepText = meterText({ ...sample, asleep: true, paused: false, eco: 0 });
    expect(asleepText).toContain("fermo");

    vi.stubGlobal("navigator", { language: "en-US" });
    const enText = meterText({ ...sample, asleep: false, paused: false, eco: 0 });
    expect(enText).toContain("120 nodes");
    expect(enText).toContain("340 links");
    vi.stubGlobal("navigator", { language: "it-IT" });

    const conf = loadConf({ getItem: () => null, setItem: () => {} });
    const fake = makeFakeChart(conf);
    const meterEl = document.createElement("div");
    const life = new Lifetime();
    const live = createBenchLive({
      root: document.createElement("div"),
      stage: document.createElement("div"),
      meter: meterEl,
      chart: fake.chart,
      pane: makeFakePane(),
      conf,
      open: vi.fn(),
      lifetime: life,
    });
    document.body.append(live.element);

    live.meter(sample);
    expect(meterEl.hidden).toBe(true);

    live.setMode("modifica");
    live.meter(sample);
    expect(meterEl.hidden).toBe(false);
    expect(meterEl.textContent).toBe(itText);
    expect(live.element.querySelector<HTMLElement>(".deck-state")?.dataset.state).toBe("pausa");

    live.dispose();
  });

  it("setMode aggiorna data-mode, data-cur, pane.update e nasconde la plancia in Esplora", () => {
    const conf = loadConf({ getItem: () => null, setItem: () => {} });
    const fake = makeFakeChart(conf);
    const pane = makeFakePane();
    const root = document.createElement("div");
    const life = new Lifetime();
    const live = createBenchLive({
      root,
      stage: document.createElement("div"),
      meter: document.createElement("div"),
      chart: fake.chart,
      pane,
      conf,
      open: vi.fn(),
      lifetime: life,
    });
    document.body.append(root, live.element);

    expect(live.element.hidden).toBe(true);
    live.setMode("modifica");
    expect(live.element.hidden).toBe(false);
    expect(root.dataset.mode).toBe("modifica");
    expect(pane.update).toHaveBeenCalledWith({ mode: "modifica" });

    live.setMode("esplora");
    expect(fake.spies.setMode).toHaveBeenCalledWith("esplora");
    expect(root.dataset.cur).toBe("hand");
    expect(live.element.hidden).toBe(true);

    live.dispose();
  });
});
