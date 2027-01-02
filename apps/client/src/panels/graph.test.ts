// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GrafoChart, GrafoChartEvents, GrafoChartOptions } from "../grafo/chart";
import type { GraphConf } from "../grafo/config";
import type { GraphState } from "../grafo/state";

const hoisted = vi.hoisted(() => ({
  failLazy: false,
  language: "it",
  lastEvents: null as GrafoChartEvents | null,
  lastLayout: undefined as GrafoChartOptions["layout"],
  lastChart: null as ReturnType<typeof makeFakeChart> | null,
  openBesideMock: vi.fn(),
  openWikilinkMock: vi.fn().mockResolvedValue(undefined),
  indexListeners: new Set<{ name: string; fn: (event: unknown) => void }>(),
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
  onEvent: (name: string, fn: (event: unknown) => void) => {
    const entry = { name, fn };
    hoisted.indexListeners.add(entry);
    return () => hoisted.indexListeners.delete(entry);
  },
}));

vi.mock("../host/query", async (original) => ({
  ...(await original<typeof import("../host/query")>()),
  settings: async () => [{ spec: { key: "locale.language" }, value: hoisted.language }],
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

import { mountStrings, t } from "../i18n/strings";
import { currentHints, resetHintSources } from "../editors/core/hints";
import { customRenderer, NO_RENDER_CONTEXT } from "../ui/custom";
import { currentPath, setPath } from "../grafo/path";
import { emit, state } from "../state/store";
import { Lifetime } from "../ui/lifetime";
import { activeGraphChart, GRAPH_NS, mountGraph } from "./graph";
import { graphPanes, setGraphMode } from "./graph-pane";

function fire(name: string, event: Record<string, string> = {}): void {
  for (const entry of [...hoisted.indexListeners]) if (entry.name === name) entry.fn({ kind: name, ...event });
}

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
    state.vaultRoot = "/vault";
    resetHintSources();
    mountLife = new Lifetime();
    mountGraph(mountLife);
  });

  afterEach(() => {
    mountLife.close();
    state.vaultRoot = "";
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

  it("il grafo locale segue la sua nota rinominata, aperto o chiuso", async () => {
    const renderer = customRenderer(GRAPH_NS, {})!;
    const local = (seed: string) => ({ nodes: [seed], edges: [], local: { seed, depth: 1, direction: "both" } });
    const host = document.createElement("div");
    document.body.append(host);
    const onAction = vi.fn();
    const dispose = renderer(host, local("Note/Seme.md"), onAction, NO_RENDER_CONTEXT);
    await tick();
    fire("document_renamed", { from: "Note/Seme.md", to: "Note/Seme due.md" });
    // L'indice non ha ancora finito: la domanda parte quando lo dice lui.
    expect(onAction).not.toHaveBeenCalled();
    fire("index_updated");
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith({ action: "seed", payload: { doc: "Note/Seme due.md" } }, []);
    dispose?.();

    // Rinominata ancora col grafo chiuso: il seme salvato è quello di prima.
    fire("document_renamed", { from: "Note/Seme due.md", to: "Altrove/Seme.md" });
    const again = vi.fn();
    const disposeAgain = renderer(host, local("Note/Seme due.md"), again, NO_RENDER_CONTEXT);
    await tick();
    expect(again).toHaveBeenCalledWith({ action: "seed", payload: { doc: "Altrove/Seme.md" } }, []);
    disposeAgain?.();

    // In un altro vault lo stesso percorso è un'altra nota.
    state.vaultRoot = "/altro";
    emit("vault", "/altro");
    const other = vi.fn();
    const disposeOther = renderer(host, local("Note/Seme due.md"), other, NO_RENDER_CONTEXT);
    await tick();
    expect(other).not.toHaveBeenCalled();
    disposeOther?.();
  });

  it("un nodo di una nota rinominata apre la nota col nome di adesso", async () => {
    const renderer = customRenderer(GRAPH_NS, {})!;
    const host = document.createElement("div");
    document.body.append(host);
    const onAction = vi.fn();
    emit("active-doc", "Note/Uno.md");
    const dispose = renderer(host, { nodes: ["Note/Uno.md", "Note/Due.md"], edges: [] }, onAction, NO_RENDER_CONTEXT);
    await tick();
    const click = (at: number) => {
      onAction.mockClear();
      host.querySelectorAll<HTMLButtonElement>(".graph-list button")[at]!.click();
      return onAction.mock.calls[0]?.[0];
    };
    // Ogni rinomina arriva due volte, come documento e come voce dell'albero.
    for (const [from, to] of [["Note/Uno.md", "Note/Tre.md"], ["Note/Tre.md", "Altrove/Tre.md"]] as const) {
      fire("document_renamed", { from, to });
      fire("entry_renamed", { from, to });
    }
    expect(click(1)).toEqual({ action: "open", payload: { doc: "Altrove/Tre.md" } });
    expect(click(0)).toEqual({ action: "open", payload: { doc: "Note/Due.md" } });
    // Una voce che non è un documento ne manda uno solo, anche al secondo cambio.
    fire("entry_renamed", { from: "Note/Due.md", to: "Note/Quattro.md" });
    fire("entry_renamed", { from: "Note/Quattro.md", to: "Note/Cinque.md" });
    expect(click(0)).toEqual({ action: "open", payload: { doc: "Note/Cinque.md" } });
    dispose?.();
  });

  it("«Attorno a» segue la nota rinominata, e dimentica quella eliminata o di un altro vault", async () => {
    const renderer = customRenderer(GRAPH_NS, {})!;
    const host = document.createElement("div");
    document.body.append(host);
    const onAction = vi.fn();
    emit("active-doc", "Note/Prima.md");
    const dispose = renderer(host, { nodes: ["Note/Prima.md"], edges: [] }, onAction, NO_RENDER_CONTEXT);
    await tick();
    const scope = () => host.querySelector(".gbar")!.textContent;
    expect(scope()).toContain(t("grafo.bar.around", { note: "Prima" }));
    fire("document_renamed", { from: "Note/Prima.md", to: "Note/Seconda.md" });
    expect(scope()).toContain(t("grafo.bar.around", { note: "Seconda" }));
    fire("document_removed", { id: "Note/Seconda.md" });
    expect(scope()).toContain(t("grafo.local.none"));

    emit("active-doc", "Note/Prima.md");
    expect(scope()).toContain(t("grafo.bar.around", { note: "Prima" }));
    // La finestra ritrovata dice la sua nota prima del segnale del vault.
    state.vaultRoot = "/altro";
    emit("vault", "/altro");
    expect(scope()).toContain(t("grafo.local.none"));
    emit("active-doc", "Sua.md");
    emit("vault", "/altro");
    expect(scope()).toContain(t("grafo.bar.around", { note: "Sua" }));
    dispose?.();
  });

  it("la strada accesa segue una nota rinominata e si toglie quando una nota è eliminata", () => {
    setPath({ from: "A.md", to: "C.md", ids: ["A.md", "B.md", "C.md"], dirs: ["→", "→"], root: state.vaultRoot ?? "" });
    fire("document_renamed", { from: "B.md", to: "Altra.md" });
    expect(currentPath()?.ids).toEqual(["A.md", "Altra.md", "C.md"]);
    fire("document_removed", { id: "Altra.md" });
    expect(currentPath()).toBeNull();
  });

  it("cambiando lingua anche l'errore e «Riprova» si traducono", async () => {
    hoisted.failLazy = true;
    const host = document.createElement("div");
    document.body.append(host);
    const dispose = customRenderer(GRAPH_NS, {})!(host, { nodes: ["Note/A.md"], edges: [] }, vi.fn(), NO_RENDER_CONTEXT);
    const speak = async (language: string) => {
      hoisted.language = language;
      fire("setting_changed", { key: "locale.language" });
      await tick();
    };
    const stop = mountStrings(() => {});
    await tick();
    try {
      await speak("en");
      expect(host.querySelector(".graph-state p")?.textContent).toBe(t("grafo.state.error"));
      expect(host.querySelector(".graph-state button")?.textContent).toBe(t("grafo.state.retry"));
      expect(host.querySelector(".graph-state button")?.textContent).not.toBe("Riprova");
    } finally {
      await speak("it");
      stop();
      dispose?.();
    }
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

    // Il segno della nota corrente segue le frecce sul grafo, anche su un'altra
    // pagina, e non rifà i bottoni: un clic cominciato su uno arriva in fondo.
    const focusOn = (id: string | null) => {
      hoisted.lastChart!.spies.focusedNode.mockReturnValue(id as never);
      hoisted.lastEvents!.focus(id);
    };
    const marked = () => [...host.querySelectorAll('.graph-list-open[aria-current="true"]')].map((each) => each.textContent);
    const first = host.querySelector(".graph-list-open");
    focusOn("Note/N00.md");
    expect(marked()).toEqual(["N00"]);
    focusOn("Note/N03.md");
    expect(marked()).toEqual(["N03"]);
    expect(host.querySelector(".graph-list-open")).toBe(first);
    focusOn("Note/N60.md");
    expect(marked()).toEqual(["N60"]);
    focusOn(null);
    expect(marked()).toEqual([]);
    expect(host.querySelectorAll(".graph-list-open").length).toBe(15);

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
