// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GraphPayload } from "../grafo/payload";
import * as dialogsMod from "../ui/dialogs";
import { Lifetime } from "../ui/lifetime";
import { KEPT_HISTORY, pressFieldHistory } from "../ui/field-history-test-support";
import * as menuMod from "../ui/menu";
import type { MenuItem } from "../ui/menu";
import { createGraphBar, type GraphBarHost } from "./graph-bar";

function makePayload(overrides: Partial<GraphPayload> = {}): GraphPayload {
  return {
    nodes: ["Note/A.md", "Note/B.md"],
    edges: [{ from: "Note/A.md", to: "Note/B.md" }],
    modified: {},
    groups: { "Note/A.md": "Note", "Note/B.md": "Note" },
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
    tags: new Set(),
    missing: new Set(),
    assets: new Set(),
    ...overrides,
  };
}

function makeHost(initial: Partial<GraphPayload> = {}, seed: string | null = "Note/A.md") {
  let payload = makePayload(initial);
  let seedDoc = seed;
  const calls = {
    onAction: vi.fn(),
    onFilterInput: vi.fn(),
    onShuffle: vi.fn(),
    onZoom: vi.fn(),
    onFit: vi.fn(),
    focusStage: vi.fn(),
  };
  const host: GraphBarHost = {
    data: () => payload,
    seedDoc: () => seedDoc,
    ...calls,
  };
  return {
    host,
    calls,
    setPayload: (patch: Partial<GraphPayload>) => {
      payload = { ...payload, ...patch };
    },
    setSeed: (s: string | null) => {
      seedDoc = s;
    },
  };
}

describe("panels/graph-bar (Piano 5 T18)", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { language: "it-IT" });
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("portata Tutto ↔ Attorno a manda seed, mostra/nasconde #g-depth e disabilita senza nota", () => {
    const life = new Lifetime();
    const fake = makeHost({}, null);
    const bar = createGraphBar(fake.host, life);
    document.body.append(bar.element);

    const localBtn = bar.element.querySelector<HTMLButtonElement>('#g-scope button[data-v="local"]')!;
    const depthWrap = bar.element.querySelector<HTMLElement>("#g-depth")!;
    expect(localBtn.disabled).toBe(true);
    expect(depthWrap.hidden).toBe(true);

    fake.setSeed("Progetti/Mostra.md");
    bar.sync();
    expect(localBtn.disabled).toBe(false);
    expect(localBtn.textContent).toContain("Mostra");

    localBtn.click();
    expect(fake.calls.onAction).toHaveBeenCalledWith("seed", { doc: "Progetti/Mostra.md" });

    fake.setPayload({ local: { seed: "Progetti/Mostra.md", depth: 2, direction: "both" } });
    bar.sync();
    expect(depthWrap.hidden).toBe(false);
    expect(depthWrap.querySelector("output")?.textContent).toBe("2 salti");

    bar.element.querySelector<HTMLButtonElement>('#g-scope button[data-v="all"]')!.click();
    expect(fake.calls.onAction).toHaveBeenCalledWith("seed", { doc: "" });

    bar.dispose();
  });

  it("più/meno salti manda depth stretto fra 1 e 3", () => {
    const life = new Lifetime();
    const fake = makeHost({ local: { seed: "Note/A.md", depth: 1, direction: "both" } });
    const bar = createGraphBar(fake.host, life);
    document.body.append(bar.element);

    bar.element.querySelector<HTMLButtonElement>('[data-g="less"]')!.click();
    expect(fake.calls.onAction).toHaveBeenLastCalledWith("depth", { depth: 1 });

    bar.element.querySelector<HTMLButtonElement>('[data-g="more"]')!.click();
    expect(fake.calls.onAction).toHaveBeenLastCalledWith("depth", { depth: 2 });

    fake.setPayload({ local: { seed: "Note/A.md", depth: 3, direction: "both" } });
    bar.sync();
    bar.element.querySelector<HTMLButtonElement>('[data-g="more"]')!.click();
    expect(fake.calls.onAction).toHaveBeenLastCalledWith("depth", { depth: 3 });

    bar.dispose();
  });

  it("filtro al volo chiama onFilterInput, Invio manda query, Esc svuota e focusStage, queryInvalid mette aria-invalid", () => {
    const life = new Lifetime();
    const fake = makeHost({ query: "tag:arte", queryInvalid: true });
    const bar = createGraphBar(fake.host, life);
    document.body.append(bar.element);

    const input = bar.element.querySelector<HTMLInputElement>("#g-filter")!;
    expect(input.getAttribute("aria-invalid")).toBe("true");

    expect(pressFieldHistory(input)).toEqual(KEPT_HISTORY);
    input.value = "mostra";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(fake.calls.onFilterInput).toHaveBeenCalledWith("mostra");

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(fake.calls.onAction).toHaveBeenCalledWith("query", { query: "mostra" });

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(input.value).toBe("");
    expect(fake.calls.onFilterInput).toHaveBeenLastCalledWith("");
    expect(fake.calls.onAction).toHaveBeenLastCalledWith("query", { query: "" });
    expect(fake.calls.focusStage).toHaveBeenCalledTimes(1);

    bar.dispose();
  });

  it("Invio ed Esc di una composizione non cercano e non svuotano il filtro", () => {
    const fake = makeHost();
    const bar = createGraphBar(fake.host, new Lifetime());
    document.body.append(bar.element);
    const input = bar.element.querySelector<HTMLInputElement>("#g-filter")!;
    input.value = "にほ";
    for (const key of ["Enter", "Escape"]) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, isComposing: true, bubbles: true, cancelable: true }));
    }
    expect(input.value).toBe("にほ");
    expect(fake.calls.onAction).not.toHaveBeenCalled();
    expect(fake.calls.focusStage).not.toHaveBeenCalled();
    bar.dispose();
  });

  it("menu Colora i nodi per gestisce folder, tag, none e Ricerca… con promptText", async () => {
    let capturedItems: readonly MenuItem[] = [];
    vi.spyOn(menuMod, "showContextMenu").mockImplementation((_anchor, items) => {
      capturedItems = items;
      return { update: () => {} };
    });
    const promptSpy = vi.spyOn(dialogsMod, "promptText").mockResolvedValue("tag:lavoro; path:diario");

    const life = new Lifetime();
    const fake = makeHost();
    const bar = createGraphBar(fake.host, life);
    document.body.append(bar.element);

    bar.element.querySelector<HTMLButtonElement>('[data-g="color"]')!.click();
    expect(capturedItems.length).toBe(4);
    expect(capturedItems[0]!.heading).toBe(true);

    capturedItems[1]!.run?.();
    expect(fake.calls.onAction).toHaveBeenCalledWith("group_by", { group_by: "tag" });

    capturedItems[3]!.run?.();
    expect(fake.calls.onAction).toHaveBeenCalledWith("group_by", { group_by: "none" });

    capturedItems[2]!.run?.();
    await Promise.resolve();
    expect(promptSpy).toHaveBeenCalledTimes(1);
    expect(fake.calls.onAction).toHaveBeenCalledWith("group_queries", {
      group_queries: ["tag:lavoro", "path:diario"],
    });
    expect(fake.calls.onAction).toHaveBeenCalledWith("group_by", { group_by: "query" });

    bar.dispose();
  });

  it("menu Nel grafo manda filter, mostra Verso solo in locale, e Rimetti in ordine chiama onShuffle", () => {
    let capturedItems: readonly MenuItem[] = [];
    vi.spyOn(menuMod, "showContextMenu").mockImplementation((_anchor, items) => {
      capturedItems = items;
      return { update: () => {} };
    });

    const life = new Lifetime();
    const fake = makeHost();
    const bar = createGraphBar(fake.host, life);
    document.body.append(bar.element);

    // Globale: 4 filtri + Rimetti in ordine (niente Verso)
    bar.element.querySelector<HTMLButtonElement>('[data-g="show"]')!.click();
    expect(capturedItems.length).toBe(5);
    expect(capturedItems[0]!.keep).toBe(true);
    capturedItems[1]!.run?.();
    expect(fake.calls.onAction).toHaveBeenCalledWith("filter", { key: "show_attachments" });
    capturedItems[4]!.run?.();
    expect(fake.calls.onShuffle).toHaveBeenCalledTimes(1);

    // Locale: 4 filtri + 3 versi + Rimetti in ordine
    fake.setPayload({ local: { seed: "Note/A.md", depth: 1, direction: "outbound" } });
    bar.sync();
    bar.element.querySelector<HTMLButtonElement>('[data-g="show"]')!.click();
    expect(capturedItems.length).toBe(8);
    expect(capturedItems[4]!.checked).toBe(true);
    capturedItems[5]!.run?.();
    expect(fake.calls.onAction).toHaveBeenCalledWith("direction", { direction: "inbound" });

    bar.dispose();
  });

  it("setIndexStale mostra refresh, e zoom/fit chiamano i callback", () => {
    const life = new Lifetime();
    const fake = makeHost();
    const bar = createGraphBar(fake.host, life);
    document.body.append(bar.element);

    const refresh = bar.element.querySelector<HTMLButtonElement>('[data-g="refresh"]')!;
    expect(refresh.hidden).toBe(true);
    bar.setIndexStale(true);
    expect(refresh.hidden).toBe(false);
    refresh.click();
    expect(fake.calls.onAction).toHaveBeenCalledWith("refresh", {});
    expect(refresh.hidden).toBe(true);

    bar.element.querySelector<HTMLButtonElement>('[data-g="out"]')!.click();
    expect(fake.calls.onZoom).toHaveBeenCalledWith(1 / 1.3);
    bar.element.querySelector<HTMLButtonElement>('[data-g="in"]')!.click();
    expect(fake.calls.onZoom).toHaveBeenCalledWith(1.3);
    bar.element.querySelector<HTMLButtonElement>('[data-g="fit"]')!.click();
    expect(fake.calls.onFit).toHaveBeenCalledTimes(1);

    bar.dispose();
  });
});
