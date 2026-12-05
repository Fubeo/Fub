// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// L'impostazione `editor.tab-focus` nell'editor dei documenti (UX-205): accesa,
// Tab e Maiusc+Tab escono sempre dal testo; un cambio arriva senza riaprire.

const state = vi.hoisted(() => ({
  on: false,
  listeners: [] as Array<(event: { key: string }) => void>,
}));

vi.mock("../../host/query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../host/query")>()),
  settings: vi.fn(async () => [{ spec: { key: "editor.tab-focus" }, value: state.on }]),
}));
vi.mock("../../state/kernel", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/kernel")>()),
  onEvent: vi.fn((type: string, handler: (event: { key: string }) => void) => {
    if (type !== "setting_changed") return () => {};
    state.listeners.push(handler);
    return () => state.listeners.splice(state.listeners.indexOf(handler), 1);
  }),
}));

import { RichEngine } from "./engine";

let engines: RichEngine[] = [];
beforeEach(() => {
  state.on = false;
});
afterEach(() => {
  for (const engine of engines) engine.destroy();
  engines = [];
  document.body.replaceChildren();
});

const doc = JSON.stringify({ format: "fub-rich", version: 1, blocks: [{ t: "para", role: { kind: "body" }, k: "P", c: [{ t: "text", x: "uno", k: "R" }] }] });

function mount(): { engine: RichEngine; editable: HTMLElement } {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = new RichEngine(parent, { label: () => "documento", onChange: () => {}, onSelectionChange: () => {} });
  engine.setDoc(doc);
  engines.push(engine);
  const editable = parent.querySelector<HTMLElement>(".rich-content")!;
  editable.focus();
  engine.select(2);
  return { engine, editable };
}

const tab = (editable: HTMLElement, shiftKey = false) =>
  editable.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", keyCode: 9, shiftKey, bubbles: true, cancelable: true }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("Tab sposta il fuoco, nel documento", () => {
  it("accesa, Tab e Maiusc+Tab escono senza scrivere", async () => {
    state.on = true;
    const { engine, editable } = mount();
    await settle();
    expect(tab(editable)).toBe(true);
    expect(tab(editable, true)).toBe(true);
    expect(engine.state.doc.textContent).toBe("uno");
  });

  it("un cambio dell'impostazione vale subito, e il disposer smette di ascoltare", async () => {
    const { engine, editable } = mount();
    await settle();
    expect(tab(editable)).toBe(false);
    state.on = true;
    for (const listener of [...state.listeners]) listener({ key: "editor.tab-focus" });
    await settle();
    expect(tab(editable)).toBe(true);
    expect(engine.state.doc.textContent).toBe("u\tno");
    engine.destroy();
    engines = [];
    expect(state.listeners).toHaveLength(0);
  });
});
