// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { openBesideMock, showGraphMock } = vi.hoisted(() => ({
  openBesideMock: vi.fn(),
  showGraphMock: vi.fn(() => true),
}));

vi.mock("../state/document-controller-open", () => ({
  openDocumentBeside: openBesideMock,
}));
vi.mock("./graph-show", () => ({
  showGraph: showGraphMock,
}));

import { clearPath, setPath, type GraphPath } from "../grafo/path";
import * as pathMod from "../grafo/path";
import { renderLocalGraph } from "./graph-local";

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    queueMicrotask(() => queueMicrotask(resolve));
  });
}

function mockStageBox() {
  return vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 260,
    bottom: 220,
    width: 260,
    height: 220,
    toJSON: () => ({}),
  } as DOMRect);
}

function samplePayload(overrides: Record<string, unknown> = {}) {
  return {
    seed: "Progetti/Mostra.md",
    depth: 1,
    direction: "both",
    total: 2,
    nodes: [
      { doc: "Progetti/Barche.md", depth: 1, via: "Progetti/Mostra.md", fw: true, bw: false },
      { doc: "Diario/Oggi.md", depth: 1, via: "Progetti/Mostra.md", fw: false, bw: true },
    ],
    groups: {
      "Progetti/Mostra.md": "Progetti",
      "Progetti/Barche.md": "Progetti",
      "Diario/Oggi.md": "Diario",
    },
    ...overrides,
  };
}

describe("panels/graph-local (Piano 5 T16)", () => {
  beforeEach(() => {
    clearPath();
    openBesideMock.mockReset();
    showGraphMock.mockReset().mockReturnValue(true);
    mockStageBox();
  });

  afterEach(async () => {
    clearPath();
    document.body.replaceChildren();
    await flushMicrotasks();
    vi.restoreAllMocks();
  });

  it("disegna anelli, nodi e archi orientati SVG dal payload", async () => {
    const parent = document.createElement("div");
    const host = document.createElement("div");
    parent.append(host);
    document.body.append(parent);

    const onAction = vi.fn();
    const dispose = renderLocalGraph(host, samplePayload(), onAction);
    await flushMicrotasks();

    expect(host.querySelectorAll(".lgv-rings ellipse").length).toBe(1);
    expect(host.querySelectorAll(".lgv-n").length).toBe(3);
    expect(host.querySelector(".lgv-n.lgv-c")?.getAttribute("data-lgv-id")).toBe("Progetti/Mostra.md");
    const edges = [...host.querySelectorAll<SVGPathElement>(".lgv-e")];
    expect(edges.length).toBe(2);
    expect(edges.every((e) => (e.getAttribute("d") ?? "").startsWith("M"))).toBe(true);
    expect(host.querySelector(".lgv-say")?.textContent).toContain("2 note vicine");

    dispose();
    await flushMicrotasks();
  });

  it("cambio profondità e verso chiama onAction con depth e direction", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onAction = vi.fn();
    const dispose = renderLocalGraph(host, samplePayload(), onAction);
    await flushMicrotasks();

    const depth2 = host.querySelector<HTMLButtonElement>('.lgv-depth button[data-v="2"]')!;
    depth2.click();
    expect(onAction).toHaveBeenCalledWith({ action: "depth", payload: { depth: 2 } }, []);

    const dirOut = host.querySelector<HTMLButtonElement>('.lgv-dir button[data-v="outbound"]')!;
    dirOut.click();
    expect(onAction).toHaveBeenCalledWith({ action: "direction", payload: { direction: "outbound" } }, []);

    dispose();
    await flushMicrotasks();
  });

  it("clic apre nota, Ctrl+clic apre accanto e Maiusc+clic accende la strada", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onAction = vi.fn();
    const selectPathSpy = vi.spyOn(pathMod, "selectPath").mockResolvedValue(null);

    const dispose = renderLocalGraph(host, samplePayload(), onAction);
    await flushMicrotasks();

    const neighbor = host.querySelector<SVGGElement>('.lgv-n[data-lgv-id="Progetti/Barche.md"]')!;
    neighbor.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onAction).toHaveBeenCalledWith({ action: "open", payload: { doc: "Progetti/Barche.md" } }, []);

    neighbor.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
    expect(openBesideMock).toHaveBeenCalledWith("Progetti/Barche.md", "row");

    neighbor.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    expect(selectPathSpy).toHaveBeenCalledWith("Progetti/Mostra.md", "Progetti/Barche.md");

    dispose();
    await flushMicrotasks();
  });

  it("tastiera: frecce, Home e Invio aprono e spostano il fuoco", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onAction = vi.fn();
    const dispose = renderLocalGraph(host, samplePayload(), onAction);
    await flushMicrotasks();

    const svg = host.querySelector<SVGSVGElement>(".lgv-svg")!;
    const seed = host.querySelector<SVGGElement>('.lgv-n[data-lgv-id="Progetti/Mostra.md"]')!;
    seed.focus();
    seed.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));

    // Muovi con ArrowUp o ArrowDown verso uno dei due vicini
    svg.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
    const movedUp = document.activeElement as Element | null;
    if (movedUp === seed) {
      svg.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    }
    expect(document.activeElement).not.toBe(seed);

    // Home riporta al seme
    svg.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(seed);

    // Invio apre il nodo a fuoco, passando dal suo clic come un pulsante vero
    const clicks: EventTarget[] = [];
    seed.addEventListener("click", (ev) => clicks.push(ev.target!));
    svg.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(clicks).toEqual([seed]);
    expect(onAction).toHaveBeenCalledWith({ action: "open", payload: { doc: "Progetti/Mostra.md" } }, []);

    dispose();
    await flushMicrotasks();
  });

  it("parcheggio a microtask riusa lo stesso .lgv sullo stesso parentElement e pulisce allo smontaggio definitivo", async () => {
    const disconnectSpy = vi.fn();
    const origRO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {
        disconnectSpy();
      }
    } as unknown as typeof ResizeObserver;

    try {
      const parent = document.createElement("div");
      const host1 = document.createElement("div");
      parent.append(host1);
      document.body.append(parent);

      const dispose1 = renderLocalGraph(host1, samplePayload(), vi.fn());
      await flushMicrotasks();
      const firstLgv = host1.querySelector(".lgv");
      expect(firstLgv).not.toBeNull();

      // Simula esattamente ui/node.ts: render nuovo su nodo staccato -> dispose vecchio -> replaceWith
      const host2 = document.createElement("div");
      const dispose2 = renderLocalGraph(host2, samplePayload({ depth: 2 }), vi.fn());
      dispose1();
      host1.replaceWith(host2);
      await flushMicrotasks();

      expect(host2.querySelector(".lgv")).toBe(firstLgv);
      expect(disconnectSpy).not.toHaveBeenCalled();

      // Smontaggio definitivo senza un nuovo mount: sia lo stage sia i due glider disconnettono i loro ResizeObserver
      dispose2();
      await flushMicrotasks();
      expect(disconnectSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
    } finally {
      globalThis.ResizeObserver = origRO;
    }
  });

  it("taglio a 150 (total > shown) mostra «Le N più vicine di M»", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const nodes = Array.from({ length: 150 }, (_, i) => ({
      doc: `N${i}.md`,
      depth: 1,
      via: "Seed.md",
      fw: true,
      bw: false,
    }));
    const dispose = renderLocalGraph(
      host,
      { seed: "Seed.md", depth: 1, direction: "both", total: 200, nodes, groups: { "Seed.md": "" } },
      vi.fn(),
    );
    await flushMicrotasks();

    expect(host.querySelector(".lgv-say")?.textContent).toBe("Le 150 più vicine di 200");

    dispose();
    await flushMicrotasks();
  });

  it("linea di metro con setPath mostra stazioni, sei qui, Mostra nel grafo ed Esc chiude", async () => {
    const host = document.createElement("div");
    document.body.append(host);

    const dispose = renderLocalGraph(host, samplePayload(), vi.fn());
    await flushMicrotasks();

    const p: GraphPath = {
      from: "Progetti/Mostra.md",
      to: "Diario/Oggi.md",
      ids: ["Progetti/Mostra.md", "Progetti/Barche.md", "Diario/Oggi.md"],
      dirs: ["→", "↔"],
      root: "",
    };
    setPath(p);

    expect(host.querySelector<HTMLElement>(".lgv-stage")?.hidden).toBe(true);
    expect(host.querySelector<HTMLElement>(".lgv-path")?.hidden).toBe(false);
    expect(host.querySelectorAll(".lgv-metro .lgv-st").length).toBe(3);
    expect(host.querySelector(".lgv-st.here small")?.textContent).toBe("sei qui");

    host.querySelector<HTMLButtonElement>('[data-lgv="show"]')!.click();
    expect(showGraphMock).toHaveBeenCalledTimes(1);
    // Il grafo grande scorda di averla già disegnata, e la porta di nuovo in vista.
    expect(pathMod.currentPath()).toEqual(p);
    expect(pathMod.currentPath()).not.toBe(p);
    expect(host.querySelectorAll(".lgv-metro .lgv-st").length).toBe(3);

    const lgv = host.querySelector<HTMLElement>(".lgv")!;
    lgv.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(host.querySelector<HTMLElement>(".lgv-path")?.hidden).toBe(true);
    expect(host.querySelector<HTMLElement>(".lgv-stage")?.hidden).toBe(false);
    expect(document.activeElement).toBe(host.querySelector(".lgv-go"));

    dispose();
    await flushMicrotasks();
  });

  it("la nota accanto al nome del riquadro conta le note intorno, o i passi della strada", async () => {
    const box = document.createElement("section");
    box.className = "box";
    box.innerHTML = '<header class="box-h"><span class="box-n"></span></header><div class="declared-view"><div></div></div>';
    document.body.append(box);
    const badge = box.querySelector(".box-n")!;
    const dispose = renderLocalGraph(box.querySelector<HTMLElement>(".declared-view > div")!, samplePayload({ total: 200 }), vi.fn());
    await flushMicrotasks();
    expect(badge.textContent).toBe("200");
    setPath({ from: "Progetti/Mostra.md", to: "Diario/Oggi.md", ids: ["Progetti/Mostra.md", "Diario/Oggi.md"], dirs: ["→"], root: "" });
    expect(badge.textContent).toBe("1");
    clearPath();
    expect(badge.textContent).toBe("200");
    dispose();
    expect(badge.textContent).toBe("");
    await flushMicrotasks();
  });
});
