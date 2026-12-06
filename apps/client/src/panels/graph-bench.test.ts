// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConf, type GraphConf } from "../grafo/config";
import type { NodeStyleId } from "../grafo/looks";
import type { NodeMeta, ThemeColors } from "../grafo/paint/types";
import type { ToolId } from "../grafo/tools-spec";
import { setReducedMotionPreference } from "../theme/reduced-motion";
import { Lifetime } from "../ui/lifetime";
import { createGraphBench, type BenchHost } from "./graph-bench";

const COLORS: ThemeColors = {
  text: "#17221b",
  muted: "#57625b",
  line: "#b0bbb3",
  edge: "#88958d",
  soft: "#d1dad4",
  accent: "#006e46",
  wash: "#cceeda",
  sheet: "#fcfefd",
  chip: "#ffffff",
  node: "#7d8a81",
  g: ["#111", "#222", "#333", "#444", "#555", "#666", "#777", "#888"],
  dark: false,
  font: "system-ui",
};

function makeFakeHost(initial?: Partial<GraphConf>) {
  let conf: GraphConf = { ...loadConf({ getItem: () => null, setItem: () => {} }), ...initial };
  let tool: ToolId = "hand";
  let paused = false;
  let speed = 1;
  let load = 0;
  let selected: NodeMeta | null = null;
  const pinned = new Set<string>();
  const pulseData = new Float32Array(32);

  const calls = {
    setConf: vi.fn((next: GraphConf, _o?: { preview?: boolean }) => {
      conf = next;
    }),
    setTool: vi.fn((id: ToolId) => {
      tool = id;
    }),
    setPaused: vi.fn((on: boolean) => {
      paused = on;
    }),
    step: vi.fn(),
    setSpeed: vi.fn((v: number) => {
      speed = v;
    }),
    setLoad: vi.fn((n: number) => {
      load = n;
    }),
    warm: vi.fn(),
    unpinAll: vi.fn(() => pinned.clear()),
    reset: vi.fn(),
    shuffle: vi.fn(),
    pin: vi.fn((id: string, on: boolean) => {
      if (on) pinned.add(id);
      else pinned.delete(id);
    }),
    open: vi.fn(),
    tryStyle: vi.fn((_id: NodeStyleId | null) => {}),
  };

  const host: BenchHost = {
    conf: () => conf,
    setConf: calls.setConf,
    selected: () => selected,
    pinnedCount: () => pinned.size,
    isPinned: (id) => pinned.has(id),
    tool: () => tool,
    setTool: calls.setTool,
    paused: () => paused,
    setPaused: calls.setPaused,
    step: calls.step,
    speed: () => speed,
    setSpeed: calls.setSpeed,
    load: () => load,
    setLoad: calls.setLoad,
    warm: calls.warm,
    unpinAll: calls.unpinAll,
    reset: calls.reset,
    shuffle: calls.shuffle,
    pin: calls.pin,
    open: calls.open,
    tryStyle: calls.tryStyle,
    pulse: () => ({ data: pulseData, at: 0 }),
    asleep: () => false,
    colors: () => COLORS,
  };

  return {
    host,
    calls,
    setSelected: (m: NodeMeta | null) => {
      selected = m;
    },
    setPinned: (id: string, on: boolean) => {
      if (on) pinned.add(id);
      else pinned.delete(id);
    },
    getConf: () => conf,
  };
}

describe("panels/graph-bench (Piano 5 T11)", () => {
  beforeEach(() => {
    document.documentElement.removeAttribute("data-motion");
  });

  afterEach(() => {
    document.body.replaceChildren();
    setReducedMotionPreference(false);
    document.documentElement.removeAttribute("data-motion");
    vi.restoreAllMocks();
  });

  it("costruisce l'albero della plancia con classi e attributi attesi", () => {
    const life = new Lifetime();
    const fake = makeFakeHost();
    const bench = createGraphBench(fake.host, life);
    document.body.append(bench.element);

    expect(bench.element.tagName).toBe("ASIDE");
    expect(bench.element.classList.contains("gbench")).toBe(true);
    expect(bench.element.querySelector("header.deck-h .deck-state")).not.toBeNull();
    expect(bench.element.querySelector(".gb-node")).not.toBeNull();
    expect(bench.element.querySelectorAll(".pers [data-preset]").length).toBe(6);
    expect(bench.element.querySelectorAll(".mains .knob.big").length).toBe(4);
    expect(bench.element.querySelector("[data-phase]")).not.toBeNull();
    expect(bench.element.querySelector(".adv .adv-h")).not.toBeNull();
    expect(bench.element.querySelector(".gb-time .gpulse")).not.toBeNull();
    expect(bench.element.querySelector(".gb-time .segm[data-speeds]")).not.toBeNull();
    expect(bench.element.querySelector('.gb-foot [data-gact="warm"]')).not.toBeNull();
    expect(bench.element.querySelector('.gb-foot [data-gact="unpin"] .unpin-n')).not.toBeNull();
    expect(bench.element.querySelector('.gb-foot [data-gact="shuffle"]')).not.toBeNull();

    bench.dispose();
  });

  it("clic su un preset chiama setConf e aggiorna aria-checked", () => {
    const life = new Lifetime();
    const fake = makeFakeHost();
    const bench = createGraphBench(fake.host, life);
    document.body.append(bench.element);

    const btn = bench.element.querySelector<HTMLButtonElement>('[data-preset="arioso"]')!;
    btn.click();

    expect(fake.calls.setConf).toHaveBeenCalledTimes(1);
    expect(fake.getConf().preset).toBe("arioso");
    expect(fake.getConf().base).toBe("arioso");
    expect(btn.getAttribute("aria-checked")).toBe("true");
    expect(bench.element.querySelector('[data-preset="organico"]')?.getAttribute("aria-checked")).toBe("false");

    bench.dispose();
  });

  it("spostare una o due manopole segna data-moved, gdot, nota personalizzazioni, reset e doppio clic ripristina", () => {
    const life = new Lifetime();
    const fake = makeFakeHost();
    const bench = createGraphBench(fake.host, life);
    document.body.append(bench.element);

    // Apri regolazioni avanzate + sezione Forze
    bench.element.querySelector<HTMLButtonElement>('[data-gact="adv"]')!.click();
    const forcesHead = bench.element.querySelector<HTMLButtonElement>('[data-gsec="forze"] .gsec-h')!;
    forcesHead.click();
    expect(bench.element.querySelector('[data-gsec="forze"] .gsec-h')?.getAttribute("aria-expanded")).toBe("true");
    expect(bench.element.querySelector('[data-gsec="forze"] .gsec-b')).not.toBeNull();

    const spreadRange = bench.element.querySelector<HTMLInputElement>('.knob[data-knob="spread"] input')!;
    spreadRange.value = "900";
    spreadRange.dispatchEvent(new Event("input", { bubbles: true }));

    expect(fake.calls.setConf).toHaveBeenLastCalledWith(expect.objectContaining({ preset: "custom" }), { preview: true });
    const baseBtn = bench.element.querySelector<HTMLButtonElement>('[data-preset="organico"]')!;
    expect(baseBtn.hasAttribute("data-moved")).toBe(true);
    const customNote = bench.element.querySelector<HTMLElement>("[data-custom]")!;
    expect(customNote.hidden).toBe(false);
    expect(customNote.querySelector("span")?.textContent).toContain("Una regolazione tua");
    expect(bench.element.querySelector<HTMLButtonElement>("[data-reset]")?.disabled).toBe(false);

    // Muovi anche una manopola dentro Forze (repulsion)
    const repRange = bench.element.querySelector<HTMLInputElement>('.knob[data-knob="repulsion"] input')!;
    repRange.value = "950";
    repRange.dispatchEvent(new Event("input", { bubbles: true }));
    repRange.dispatchEvent(new Event("change", { bubbles: true }));

    expect(fake.calls.setConf).toHaveBeenLastCalledWith(expect.objectContaining({ preset: "custom" }), undefined);
    expect(bench.element.querySelector<HTMLElement>('[data-gsec="forze"] .gdot')?.hidden).toBe(false);
    expect(customNote.querySelector("span")?.textContent).toContain("2 regolazioni tue");

    // Doppio clic sulla manopola spread torna al default
    const spreadKnob = bench.element.querySelector<HTMLElement>('.knob[data-knob="spread"]')!;
    spreadKnob.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(spreadKnob.hasAttribute("data-moved")).toBe(false);
    expect(customNote.querySelector("span")?.textContent).toContain("Una regolazione tua");

    bench.dispose();
  });

  it("gli interruttori sono input.setting-switch[role=switch] e Invio li commuta", () => {
    const life = new Lifetime();
    const fake = makeFakeHost();
    const bench = createGraphBench(fake.host, life);
    document.body.append(bench.element);

    bench.element.querySelector<HTMLButtonElement>('[data-gact="adv"]')!.click();
    bench.element.querySelector<HTMLButtonElement>('[data-gsec="scena"] .gsec-h')!.click();

    const sw = bench.element.querySelector<HTMLInputElement>('input.setting-switch[role="switch"][data-tog="grid"]')!;
    expect(sw).not.toBeNull();
    const before = fake.getConf().graphics.grid;
    sw.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(fake.getConf().graphics.grid).toBe(!before);

    bench.dispose();
  });

  it("le frecce si spostano fra gli strumenti", () => {
    const life = new Lifetime();
    const fake = makeFakeHost();
    const bench = createGraphBench(fake.host, life);
    document.body.append(bench.element);

    bench.element.querySelector<HTMLButtonElement>('[data-gact="adv"]')!.click();
    bench.element.querySelector<HTMLButtonElement>('[data-gsec="strumenti"] .gsec-h')!.click();

    const tools = [...bench.element.querySelectorAll<HTMLButtonElement>(".tool-c")];
    expect(tools.length).toBe(7);
    tools[0]!.focus();
    tools[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(tools[1]);

    bench.dispose();
  });

  it("dispose ferma il ciclo dei campioni e col moto ridotto il ciclo non parte", () => {
    const rafSpy = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(() => 42);
    const cafSpy = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});

    setReducedMotionPreference(true);
    const lifeReduced = new Lifetime();
    const fakeReduced = makeFakeHost();
    const benchReduced = createGraphBench(fakeReduced.host, lifeReduced);
    document.body.append(benchReduced.element);
    expect(rafSpy).not.toHaveBeenCalled();
    benchReduced.dispose();

    setReducedMotionPreference(false);
    const life = new Lifetime();
    const fake = makeFakeHost();
    const bench = createGraphBench(fake.host, life);
    document.body.append(bench.element);
    expect(rafSpy).toHaveBeenCalled();
    bench.dispose();
    expect(cafSpy).toHaveBeenCalledWith(42);

    const callsAfter = rafSpy.mock.calls.length;
    bench.sync();
    expect(rafSpy.mock.calls.length).toBe(callsAfter);
  });

  it("mostra la scheda del nodo selezionato e gestisce fase e stato", () => {
    const life = new Lifetime();
    const fake = makeFakeHost();
    fake.setSelected({ id: "Note/A.md", t: "Nota A", kind: "note", g: 0, deg: 3 });
    fake.setPinned("Note/A.md", true);
    const bench = createGraphBench(fake.host, life);
    document.body.append(bench.element);

    expect(bench.element.querySelector(".gcard-t b")?.textContent).toBe("Nota A");
    expect(bench.element.querySelector('.gcard [data-gact="pin"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(bench.element.querySelector(".unpin-n")?.textContent).toBe("1");

    bench.setPhase("liquido");
    const ph = bench.element.querySelector<HTMLElement>("[data-phase]")!;
    expect(ph.hidden).toBe(false);
    expect(ph.dataset.phase).toBe("liquido");

    bench.setState("moto", "vivo");
    expect(bench.element.querySelector<HTMLElement>(".deck-state")?.dataset.state).toBe("moto");
    expect(bench.element.querySelector(".deck-state em")?.textContent).toBe("vivo");

    bench.dispose();
  });
});
