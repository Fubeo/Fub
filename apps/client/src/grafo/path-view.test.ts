// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

const notifyMock = vi.hoisted(() =>
  vi.fn(() => ({ withdraw: vi.fn(), rewrite: vi.fn() })),
);

vi.mock("../ui/notify", () => ({
  notify: notifyMock,
}));

const neighbors = vi.hoisted(() => vi.fn());
vi.mock("../host/query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../host/query")>()),
  neighbors,
  vaultEntries: async () => ({ items: [], offset: 0, total: 0 }),
}));

import { t } from "../i18n/strings";
import { Lifetime } from "../ui/lifetime";
import { createGrafoChart } from "./chart";
import { loadConf } from "./config";
import { clearPath, currentPath, pathNoteRenamed, setPath } from "./path";
import { readGraphPayload } from "./payload";
import { createPathView } from "./path-view";

function makeChart(
  nodes: readonly string[],
  edges: readonly { from: string; to: string }[],
) {
  const chart = createGrafoChart({
    conf: loadConf({ getItem: () => null, setItem: () => {} }),
    events: {
      say: () => {},
      count: () => {},
      groups: () => {},
      phase: () => {},
      meter: () => {},
      select: () => {},
      pins: () => {},
      pick: () => {},
      focus: () => {},
    },
    schedule: () => 1,
    cancel: () => {},
  });
  chart.setData(readGraphPayload({ nodes, edges }));
  return chart;
}

describe("grafo/path-view (Piano 5 T20)", () => {
  afterEach(() => {
    clearPath();
    notifyMock.mockClear();
  });

  it("calcola ix/bounds, crea e aggiorna .gp-pill, passa a tutto se un nodo manca in locale e chiude col bottone", () => {
    const life = new Lifetime();
    const stage = document.createElement("div");
    stage.tabIndex = -1;
    document.body.append(stage);

    const chart = makeChart(
      ["a.md", "b.md", "c.md"],
      [
        { from: "a.md", to: "b.md" },
        { from: "b.md", to: "c.md" },
      ],
    );

    let localScope = true;
    const switchToAllScope = vi.fn(() => {
      localScope = false;
    });

    const view = createPathView({
      stage,
      chart,
      isLocalScope: () => localScope,
      switchToAllScope,
      seedNote: () => "a.md",
      lifetime: life,
    });
    chart.setPath(view.layer);

    // Strada con un nodo assente nel mondo locale -> chiede switchToAllScope
    setPath({ from: "a.md", to: "z.md", ids: ["a.md", "z.md"], dirs: ["→"], root: "" });
    expect(switchToAllScope).toHaveBeenCalledTimes(1);
    expect(stage.querySelector(".gp-pill")).toBeNull();

    // Strada tutta presente -> mostra .gp-pill con A → b → c e 2 passi
    setPath({ from: "a.md", to: "c.md", ids: ["a.md", "b.md", "c.md"], dirs: ["→", "→"], root: "" });
    const pill = stage.querySelector<HTMLDivElement>(".gp-pill");
    expect(pill).not.toBeNull();
    expect(pill?.querySelector(".gp-t")?.textContent).toContain("a");
    expect(pill?.querySelector(".gp-t")?.textContent).toContain("c");
    expect(pill?.querySelector(".gp-n")?.textContent).toContain("2");
    expect(view.layer.frame).toBe(true);
    expect(view.layer.ix()?.edges.every((list) => list.length === 1)).toBe(true);

    // Clic sul pulsante × chiude la strada e rimuove .gp-pill
    pill?.querySelector<HTMLButtonElement>('[data-gp="x"]')?.click();
    expect(stage.querySelector(".gp-pill")).toBeNull();
    expect(view.clear()).toBe(false);

    life.close();
    stage.remove();
  });

  it("sul grafo intero, una strada con una nota assente toglie la pillola precedente e avvisa una volta sola", () => {
    const life = new Lifetime();
    const stage = document.createElement("div");
    document.body.append(stage);

    const chart = makeChart(
      ["a.md", "b.md", "c.md"],
      [
        { from: "a.md", to: "b.md" },
        { from: "b.md", to: "c.md" },
      ],
    );
    const switchToAllScope = vi.fn();

    const view = createPathView({
      stage,
      chart,
      isLocalScope: () => false,
      switchToAllScope,
      seedNote: () => "a.md",
      lifetime: life,
    });
    chart.setPath(view.layer);

    setPath({ from: "a.md", to: "c.md", ids: ["a.md", "b.md", "c.md"], dirs: ["→", "→"], root: "" });
    expect(stage.querySelector(".gp-pill")).not.toBeNull();
    expect(view.layer.frame).toBe(true);

    setPath({ from: "a.md", to: "z.md", ids: ["a.md", "z.md"], dirs: ["→"], root: "" });
    expect(stage.querySelector(".gp-pill")).toBeNull();
    expect(view.layer.frame).toBe(false);
    expect(switchToAllScope).not.toHaveBeenCalled();
    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledWith(t("grafo.path.not_in_graph"));

    view.onRebuild();
    expect(notifyMock).toHaveBeenCalledTimes(1);

    life.close();
    stage.remove();
  });

  it("una strada già disegnata non riporta il grafo locale su tutto e riappare quando tornano le note", () => {
    const life1 = new Lifetime();
    const stage1 = document.createElement("div");
    document.body.append(stage1);

    const chart1 = makeChart(
      ["a.md", "b.md", "c.md"],
      [
        { from: "a.md", to: "b.md" },
        { from: "b.md", to: "c.md" },
      ],
    );
    const view1 = createPathView({
      stage: stage1,
      chart: chart1,
      isLocalScope: () => false,
      switchToAllScope: vi.fn(),
      seedNote: () => "a.md",
      lifetime: life1,
    });
    chart1.setPath(view1.layer);

    setPath({ from: "a.md", to: "c.md", ids: ["a.md", "b.md", "c.md"], dirs: ["→", "→"], root: "" });
    expect(stage1.querySelector(".gp-pill")).not.toBeNull();
    life1.close();
    stage1.remove();

    const life2 = new Lifetime();
    const stage2 = document.createElement("div");
    document.body.append(stage2);

    const chart2 = makeChart(["a.md", "b.md"], [{ from: "a.md", to: "b.md" }]);
    const switchToAllScope = vi.fn();
    const view2 = createPathView({
      stage: stage2,
      chart: chart2,
      isLocalScope: () => true,
      switchToAllScope,
      seedNote: () => "a.md",
      lifetime: life2,
    });
    chart2.setPath(view2.layer);
    view2.onRebuild();

    expect(switchToAllScope).not.toHaveBeenCalled();
    expect(stage2.querySelector(".gp-pill")).toBeNull();
    expect(view2.layer.frame).toBe(false);

    chart2.setData(
      readGraphPayload({
        nodes: ["a.md", "b.md", "c.md"],
        edges: [
          { from: "a.md", to: "b.md" },
          { from: "b.md", to: "c.md" },
        ],
      }),
    );
    view2.onRebuild();
    expect(stage2.querySelector(".gp-pill")).not.toBeNull();
    expect(view2.layer.frame).toBe(true);

    life2.close();
    stage2.remove();
  });

  it("una nota rinominata resta accesa sul disegno di prima, col nome nuovo e senza muovere l'inquadratura", () => {
    const life = new Lifetime();
    const stage = document.createElement("div");
    document.body.append(stage);
    const chart = makeChart(
      ["a.md", "b.md", "c.md"],
      [
        { from: "a.md", to: "b.md" },
        { from: "b.md", to: "c.md" },
      ],
    );
    const switchToAllScope = vi.fn();
    const view = createPathView({
      stage,
      chart,
      isLocalScope: () => true,
      switchToAllScope,
      seedNote: () => "a.md",
      lifetime: life,
    });
    chart.setPath(view.layer);
    setPath({ from: "a.md", to: "c.md", ids: ["a.md", "b.md", "c.md"], dirs: ["→", "→"], root: "" });
    // Chi guarda ha spostato il grafo: la rinomina non lo riporta sulla strada.
    chart.state().follow = false;

    pathNoteRenamed("b.md", "Beta.md");
    pathNoteRenamed("Beta.md", "Seconda.md");
    expect(stage.querySelector(".gp-t")?.textContent).toBe("a → Seconda → c");
    expect(view.layer.ix()?.ix).toEqual([0, 1, 2]);
    expect(view.layer.frame).toBe(true);
    expect(chart.state().follow).toBe(false);
    expect(switchToAllScope).not.toHaveBeenCalled();
    expect(notifyMock).not.toHaveBeenCalled();

    life.close();
    stage.remove();
  });

  it("Maiusc+clic su una nota rinominata da quando il grafo è disegnato cerca il nome nuovo", async () => {
    neighbors.mockResolvedValue({ items: [{ doc: "Beta.md", via: "a.md", depth: 1 }], offset: 0, total: 1 });
    const life = new Lifetime();
    const stage = document.createElement("div");
    const chart = makeChart(["a.md", "b.md"], [{ from: "a.md", to: "b.md" }]);
    const view = createPathView({
      stage,
      chart,
      isLocalScope: () => false,
      switchToAllScope: vi.fn(),
      seedNote: () => "a.md",
      lifetime: life,
    });
    pathNoteRenamed("b.md", "Beta.md");
    view.pathTo(1);
    await vi.waitFor(() => expect(currentPath()?.ids).toEqual(["a.md", "Beta.md"]));
    expect(stage.querySelector(".gp-pill")).not.toBeNull();
    life.close();
  });

  it("una strada mai disegnata, accesa prima di creare la vista in locale, chiede tutto una sola volta", () => {
    const life = new Lifetime();
    const stage = document.createElement("div");
    document.body.append(stage);

    const chart = makeChart(
      ["a.md", "b.md", "c.md"],
      [
        { from: "a.md", to: "b.md" },
        { from: "b.md", to: "c.md" },
      ],
    );
    const switchToAllScope = vi.fn();

    setPath({ from: "a.md", to: "z.md", ids: ["a.md", "z.md"], dirs: ["→"], root: "" });
    const view = createPathView({
      stage,
      chart,
      isLocalScope: () => true,
      switchToAllScope,
      seedNote: () => "a.md",
      lifetime: life,
    });
    chart.setPath(view.layer);
    view.onRebuild();

    expect(switchToAllScope).toHaveBeenCalledTimes(1);
    expect(stage.querySelector(".gp-pill")).toBeNull();

    life.close();
    stage.remove();
  });

  function mounted() {
    const life = new Lifetime();
    const chart = makeChart(["a.md", "b.md"], [{ from: "a.md", to: "b.md" }]);
    const stage = document.createElement("div");
    const view = createPathView({
      stage,
      chart,
      isLocalScope: () => false,
      switchToAllScope: () => {},
      seedNote: () => "a.md",
      lifetime: life,
    });
    chart.setPath(view.layer);
    return { life, stage, view, b: chart.state().meta.findIndex((each) => each.id === "b.md") };
  }

  it("una strada che non si riesce a cercare lo dice", async () => {
    neighbors.mockRejectedValue(new Error("indice chiuso"));
    const { life, view, b } = mounted();
    view.pathTo(b);
    await vi.waitFor(() => expect(notifyMock).toHaveBeenCalledWith(t("grafo.state.error"), "guasto"));
    life.close();
  });

  it("una strada tolta mentre si cerca non si accende dopo", async () => {
    let answer!: (page: unknown) => void;
    neighbors.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const page = { items: [{ doc: "b.md", via: "a.md", depth: 1 }], offset: 0, total: 1 };
    neighbors.mockResolvedValue(page);
    const { life, view, b } = mounted();
    view.pathTo(b);
    view.clear();
    answer(page);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(currentPath()).toBeNull();
    // Senza toglierla, la stessa ricerca la accende.
    view.pathTo(b);
    await vi.waitFor(() => expect(currentPath()?.ids).toEqual(["a.md", "b.md"]));
    life.close();
  });

  it("la × ferma anche la strada nuova ancora in cerca", async () => {
    const page = { items: [{ doc: "b.md", via: "a.md", depth: 1 }], offset: 0, total: 1 };
    neighbors.mockResolvedValue(page);
    const { life, stage, view, b } = mounted();
    view.pathTo(b);
    await vi.waitFor(() => expect(currentPath()).not.toBeNull());
    let answer!: (page: unknown) => void;
    neighbors.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    view.pathTo(b);
    stage.querySelector<HTMLElement>('.gp-pill [data-gp="x"]')!.click();
    answer(page);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(currentPath()).toBeNull();
    life.close();
  });
});
