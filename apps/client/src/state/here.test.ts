// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { savePen } from "../editors/canvas/preferences";
import { createCanvasViewMemory } from "../editors/canvas/view-state";
import { RecentCommands } from "../editors/canvas/chrome/command-search";
import { DEFAULT_INK_CHOICE } from "../editors/canvas/ink-record";
import { saveRecentColors } from "../editors/spatial/preferences";
import { remembered } from "../editors/spatial/remembered";
import { createFakeHost } from "../host/fake";
import { api } from "../host/ipc";
import { state } from "./store";

/// Gli stati di vista di due vault, con la prima chiamata che si può trattenere.
const saved = new Map<string, unknown>();
let hold: Promise<void> = Promise.resolve();
const was = state.vaultRoot;

beforeEach(() => {
  saved.clear();
  hold = Promise.resolve();
  vi.spyOn(api, "viewState").mockImplementation(async (key, vault) => {
    await hold;
    return (saved.get(`${vault}|${key}`) ?? null) as never;
  });
  vi.spyOn(api, "setViewState").mockImplementation(async (key, value, vault) => {
    await hold;
    saved.set(`${vault}|${key}`, value);
  });
  state.vaultRoot = "/A";
});
afterEach(() => {
  vi.restoreAllMocks();
  state.vaultRoot = was;
});
const settled = () => new Promise((done) => setTimeout(done, 5));

it("l'host finto tiene separati gli stati di vista dei vault", async () => {
  const fake = createFakeHost({ root: "/A", viewStates: { k: 1 } }).module.api;
  await fake.setViewState("k", 2, "/B");
  expect(await fake.viewState("k")).toBe(1);
  expect(await fake.viewState("k", "/A")).toBe(1);
  await fake.openVault("/B");
  expect(await fake.viewState("k")).toBe(2);
});

describe("una scelta resta nel vault in cui è fatta", () => {
  it("anche se aspetta il suo turno mentre se ne apre un altro", async () => {
    let free!: () => void;
    hold = new Promise((done) => { free = done; });
    saveRecentColors(["#111111"]);
    saveRecentColors(["#222222"]);
    savePen(DEFAULT_INK_CHOICE);
    savePen(DEFAULT_INK_CHOICE);
    state.vaultRoot = "/B";
    free();
    await settled();
    expect(saved.size).toBe(2);
    expect([...saved.keys()].every((key) => key.startsWith("/A|"))).toBe(true);
    expect(saved.get("/A|draw.colors")).toEqual({ colors: ["#222222"] });
  });

  it("e le preferenze a pezzi non portano di là ciò che era scelto di qua", async () => {
    const parts = { start: {} as Record<string, number>, clean: (v: unknown) => (v ?? {}) as Record<string, number>, apply: (b: Record<string, number>, c: Record<string, number>) => ({ ...b, ...c }) };
    saved.set("/A|k", { a: 1 });
    saved.set("/B|k", { b: 1 });
    const one = remembered("k", parts);
    await one.read();
    one.save({ x: 2 });
    state.vaultRoot = "/B";
    // Il disegno di B sceglie prima di aver letto.
    one.save({ y: 3 });
    await settled();
    expect(saved.get("/A|k")).toEqual({ a: 1, x: 2 });
    expect(saved.get("/B|k")).toEqual({ b: 1, y: 3 });
    // Scelta non ancora letta, e subito via: va sopra ciò che c'era.
    const two = remembered("k", parts);
    two.save({ z: 4 });
    state.vaultRoot = "/A";
    two.current();
    two.save({ w: 5 });
    await settled();
    expect(saved.get("/B|k")).toEqual({ b: 1, y: 3, z: 4 });
    expect(saved.get("/A|k")).toEqual({ a: 1, x: 2, w: 5 });
  });

  it("due lavagne con lo stesso nome non si scambiano vista e comandi recenti", async () => {
    const store = { get: (key: string, ...v: string[]) => api.viewState(key, ...v), set: (key: string, value: unknown, ...v: string[]) => api.setViewState(key, value, ...v) };
    const memory = createCanvasViewMemory(store);
    const recent = new RecentCommands({ read: (id, ...v) => api.viewState(id, ...v), write: (id, value, ...v) => api.setViewState(id, value, ...v) });
    void memory.write("Tavola.canvas", "vista A", "/A");
    recent.remember("Tavola.canvas", "canvas.uno");
    state.vaultRoot = "/B";
    expect(recent.list("Tavola.canvas")).toEqual([]);
    recent.remember("Tavola.canvas", "canvas.due");
    expect(await memory.read("Tavola.canvas", "/B")).toBeNull();
    await settled();
    expect(saved.get("/A|canvas.view:Tavola.canvas")).toBe("vista A");
    expect(saved.get("/A|Tavola.canvas")).toMatchObject({ recent: ["canvas.uno"] });
    expect(saved.get("/B|Tavola.canvas")).toMatchObject({ recent: ["canvas.due"] });
  });
});
