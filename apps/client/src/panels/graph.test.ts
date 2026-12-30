// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GrafoChart, GrafoChartEvents, GrafoChartOptions } from "../grafo/chart";
import type { GraphConf } from "../grafo/config";
import type { GraphState } from "../grafo/state";

const hoisted = vi.hoisted(() => ({
  failLazy: false,
  lastEvents: null as GrafoChartEvents | null,
  lastLayout: undefined as GrafoChartOptions["layout"],
  lastChart: null as ReturnType<typeof makeFakeChart> | null,
  openBesideMock: vi.fn(),
  openWikilinkMock: vi.fn().mockResolvedValue(undefined),
  indexListeners: new Set<{ name: string; fn: () => void }>(),
  notifyMock: vi.fn(() => ({ withdraw: vi.fn(), rewrite: vi.fn() })),
}));

function makeFakeChart(conf: GraphConf, events: GrafoChartEvents) {
  const state: Partial<GraphState> = {
    sel: -1,
    focus: -1,
    only: null,
    meta: [],
    idx: new Map(),
    pins: new Set<string>(),
    labels: { labDirty: false } as GraphState["labels"],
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
  const spies = {
    mount: vi.fn((stage: HTMLElement) => {
      const bg = document.createElement("canvas");
      bg.className = "graph-bg";
      const main = document.createElement("canvas");
      main.className = "graph-main";
      stage.append(bg, main);
    }),
    unmount: vi.fn(),
    setData: vi.fn((payload: { nodes: string[] }) => {
      state.meta = payload.nodes.map((id) => ({ id, t: id, kind: "note", g: 0, deg: 1 }));
      events.count({ notes: payload.nodes.length, links: 0 });
      events.groups(["Note"]);
    }),
    setSeed: vi.fn(),
    setOpen: vi.fn(),
    setConf: vi.fn((next: GraphConf) => {
      conf = next;
    }),
    tryStyle: vi.fn(),
    setMode: vi.fn(),
    setTool: vi.fn(),
    setPaused: vi.fn(),
    step: vi.fn(),
    setSpeed: vi.fn(),
    setLoad: vi.fn(),
    warm: vi.fn(),
    reheat: vi.fn(),
    shuffle: vi.fn(),
    kick: vi.fn(),
    unpinAll: vi.fn(() => []),
    pin: vi.fn(),
    select: vi.fn(),
    pick: vi.fn(),
    zoomBy: vi.fn(),
    fitAll: vi.fn(),
    resize: vi.fn(),
    refreshSay: vi.fn(),
    focusNode: vi.fn(),
    focusedNode: vi.fn(() => null),
    setFilter: vi.fn(),
    isolateGroup: vi.fn((g: number | null) => {
      state.only = g;
    }),
    setPath: vi.fn(),
    setA11yLabel: vi.fn(),
    nodeCount: vi.fn(() => state.meta?.length ?? 0),
    snapshot: vi.fn(() => ({
      at: new Map<string, [number, number]>([["Note/A.md", [10, 20]]]),
      pins: new Set(["Note/A.md"]),
    })),
    pulse: vi.fn(() => ({ data: new Float32Array(16), at: 0 })),
    state: () => state as GraphState,
  };
  return { chart: spies as unknown as GrafoChart, spies, state: state as GraphState, getConf: () => conf };
}

vi.mock("../grafo/lazy", () => ({
  noteGraphOpened: vi.fn(),
  warmGraph: vi.fn().mockResolvedValue(undefined),
  createGrafoChart: (options: GrafoChartOptions) => {
    if (hoisted.failLazy) throw new Error("lazy-boom");
    hoisted.lastEvents = options.events;
    hoisted.lastLayout = options.layout;
    const fake = makeFakeChart(options.conf, options.events);
    hoisted.lastChart = fake;
    return fake.chart;
  },
}));

vi.mock("../state/document-controller-open", () => ({
  openDocumentBeside: hoisted.openBesideMock,
}));

vi.mock("../state/document-controller", () => ({
  openWikilink: hoisted.openWikilinkMock,
}));

vi.mock("../state/kernel", () => ({
  onEvent: (name: string, fn: () => void) => {
    const entry = { name, fn };
    hoisted.indexListeners.add(entry);
    return () => hoisted.indexListeners.delete(entry);
  },
}));

vi.mock("../ui/notify", () => ({
  notify: hoisted.notifyMock,
}));

vi.mock("./graph-local", () => ({
  mountLocalGraph: vi.fn(),
}));

vi.mock("./graph-commands", () => ({
  mountGraphCommands: vi.fn(),
}));

import { t } from "../i18n/strings";
import { currentHints, resetHintSources } from "../editors/core/hints";
import { customRenderer, NO_RENDER_CONTEXT } from "../ui/custom";
import { state } from "../state/store";
import { Lifetime } from "../ui/lifetime";
import { activeGraphChart, GRAPH_NS, mountGraph } from "./graph";
import { graphPanes, setGraphMode } from "./graph-pane";

async function tick(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("panels/graph (Piano 5 T19)", () => {
  let mountLife: Lifetime;

  beforeEach(() => {
    hoisted.failLazy = false;
    hoisted.lastEvents = null;
    hoisted.lastChart = null;
    hoisted.openBesideMock.mockReset();
    hoisted.openWikilinkMock.mockReset().mockResolvedValue(undefined);
    hoisted.notifyMock.mockClear();
    hoisted.indexListeners.clear();
    resetHintSources();
    mountLife = new Lifetime();
    mountGraph(mountLife);
  });

  afterEach(() => {
    mountLife.close();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it("monta il grafo, collega GrafoChart, GraphPane, HintSource, legenda e pulisce al teardown", async () => {
    const renderer = customRenderer(GRAPH_NS, {});
    expect(renderer).toBeDefined();

    const paneEl = document.createElement("div");
    paneEl.dataset.pane = "p1";
    const host = document.createElement("div");
    paneEl.append(host);
    document.body.append(paneEl);

    const onAction = vi.fn();
    const dispose = renderer!(
      host,
      { nodes: ["Note/A.md", "Note/B.md"], edges: [{ from: "Note/A.md", to: "Note/B.md" }] },
      onAction,
      NO_RENDER_CONTEXT,
    );

    expect(host.querySelector(".gstage")?.getAttribute("aria-busy")).toBe("true");
    await tick();

    expect(host.querySelector(".gstage")?.hasAttribute("aria-busy")).toBe(false);
    expect(host.querySelector("canvas.graph-main")).not.toBeNull();
    expect(host.querySelector("aside.gbench")).not.toBeNull();
    expect(graphPanes().length).toBe(1);
    expect(activeGraphChart()).toBe(hoisted.lastChart!.chart);

    // HintSource + regione viva .graph-status
    hoisted.lastEvents!.say("Nota A · 1 collegamento");
    expect(host.querySelector(".graph-status")?.textContent).toBe("Nota A · 1 collegamento");
    expect(currentHints()).toEqual({
      id: "grafo",
      items: [{ keys: [], say: "Nota A · 1 collegamento" }],
    });

    // Cambio modo tramite graph-pane
    expect(setGraphMode("modifica")).toBe(true);
    expect(host.querySelector<HTMLElement>(".graph")?.dataset.mode).toBe("modifica");

    // Un lotto (tanti file creati fuori da Fub) dà solo `batch_ended`, non
    // `index_updated`: anche lui mostra il bottone aggiorna.
    const refresh = host.querySelector<HTMLElement>('[data-g="refresh"]')!;
    const fire = (name: string) => {
      for (const entry of hoisted.indexListeners) if (entry.name === name) entry.fn();
    };
    expect(refresh.hidden).toBe(true);
    fire("batch_ended");
    expect(refresh.hidden).toBe(false);
    expect(refresh.getAttribute("aria-label")).toBe(t("grafo.bar.refresh"));
    refresh.hidden = true;
    fire("index_updated");
    expect(refresh.hidden).toBe(false);

    // Teardown: smonta chart e deregistra pane
    dispose?.();
    expect(hoisted.lastChart!.spies.snapshot).toHaveBeenCalledTimes(1);
    expect(hoisted.lastChart!.spies.unmount).toHaveBeenCalledTimes(1);
    expect(graphPanes().length).toBe(0);
    expect(activeGraphChart()).toBeNull();
  });

  it("riapre col layout e i nodi fissati di prima, ma solo nello stesso vault", async () => {
    const renderer = customRenderer(GRAPH_NS, {})!;
    const visit = async (vault: string) => {
      state.vaultRoot = vault;
      const paneEl = document.createElement("div");
      paneEl.dataset.pane = "p1";
      const host = document.createElement("div");
      paneEl.append(host);
      document.body.append(paneEl);
      const dispose = renderer(host, { nodes: ["Note/A.md"], edges: [] }, vi.fn(), NO_RENDER_CONTEXT);
      await tick();
      dispose?.();
      return hoisted.lastLayout;
    };
    try {
      await visit("/uno");
      const again = await visit("/uno");
      expect([...again!.pins]).toEqual(["Note/A.md"]);
      expect(again!.at.get("Note/A.md")).toEqual([10, 20]);
      expect(await visit("/due")).toBeUndefined();
    } finally {
      state.vaultRoot = "";
    }
  });

  it("mostra lo stato vuoto con 0 nodi e lo stato errore con Riprova se il motore fallisce", async () => {
    const renderer = customRenderer(GRAPH_NS, {})!;

    // Errore + Riprova
    hoisted.failLazy = true;
    const hostErr = document.createElement("div");
    document.body.append(hostErr);
    const disposeErr = renderer(hostErr, { nodes: ["Note/A.md"], edges: [] }, vi.fn(), NO_RENDER_CONTEXT);
    await tick();

    const retryBtn = hostErr.querySelector<HTMLButtonElement>(".graph-state button.gbtn");
    expect(retryBtn).not.toBeNull();
    expect(hoisted.notifyMock).toHaveBeenCalled();

    hoisted.failLazy = false;
    retryBtn!.click();
    await tick();
    expect(hostErr.querySelector<HTMLElement>(".graph-state")?.hidden).toBe(true);
    disposeErr?.();

    // Stato vuoto
    const hostEmpty = document.createElement("div");
    document.body.append(hostEmpty);
    const disposeEmpty = renderer(hostEmpty, { nodes: [], edges: [] }, vi.fn(), NO_RENDER_CONTEXT);
    await tick();
    expect(hostEmpty.querySelector<HTMLElement>(".graph-state")?.hidden).toBe(false);
    expect(hostEmpty.querySelector(".graph-state p")?.textContent).toContain("Nessuna nota");
    disposeEmpty?.();
  });

  it("una nota sola fuori dalla pagina si dice al singolare", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const nodes = Array.from({ length: 51 }, (_, i) => `Note/N${String(i).padStart(2, "0")}.md`);
    const dispose = customRenderer(GRAPH_NS, {})!(host, { nodes, edges: [] }, vi.fn(), NO_RENDER_CONTEXT);
    await tick();
    expect(host.querySelector(".graph-list-more")?.textContent).toMatch(/un'altra nota|one more note/);
    dispose?.();
  });

  it("elenco accessibile paginato a 50 e gestione pick per note, Ctrl+click, tag, ghost, file e fake", async () => {
    const renderer = customRenderer(GRAPH_NS, {})!;
    const host = document.createElement("div");
    document.body.append(host);
    const onAction = vi.fn();

    const nodes = Array.from({ length: 65 }, (_, i) => `Note/N${String(i).padStart(2, "0")}.md`);
    const dispose = renderer(host, { nodes, edges: [] }, onAction, NO_RENDER_CONTEXT);
    await tick();

    expect(host.querySelectorAll(".graph-list-open").length).toBe(50);
    expect(host.querySelector<HTMLElement>(".graph-list-page")?.hidden).toBe(false);
    expect(host.querySelector(".graph-list-more")?.textContent).toContain("15");

    // Pick su nota, Ctrl+nota, tag, ghost, file, fake
    hoisted.lastEvents!.pick({ id: "Note/N00.md", t: "N00", kind: "note", g: 0, deg: 1 }, false);
    expect(onAction).toHaveBeenCalledWith({ action: "open", payload: { doc: "Note/N00.md" } }, []);

    hoisted.lastEvents!.pick({ id: "Note/N00.md", t: "N00", kind: "note", g: 0, deg: 1 }, true);
    expect(hoisted.openBesideMock).toHaveBeenCalledWith("Note/N00.md", "row");

    hoisted.lastEvents!.pick({ id: "#arte", t: "#arte", kind: "tag", g: -1, deg: 1 }, false);
    expect(onAction).toHaveBeenCalledWith({ action: "open", payload: { tag: "arte" } }, []);

    hoisted.lastEvents!.pick({ id: "Mancante.md", t: "Mancante", kind: "ghost", g: -1, deg: 1 }, false);
    expect(hoisted.openWikilinkMock).toHaveBeenCalledWith("Mancante.md");

    hoisted.lastEvents!.pick({ id: "foto.png", t: "foto.png", kind: "file", g: -1, deg: 1 }, false);
    hoisted.lastEvents!.pick({ id: "fake-1", t: "", kind: "note", g: -1, deg: 0, fake: true }, false);
    expect(hoisted.notifyMock).toHaveBeenCalledTimes(2);

    dispose?.();
  });
});
