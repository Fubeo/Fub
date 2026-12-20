// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPartContext, type DocumentHandle, type DxStateValue, type PaneState, type PartContextHandle } from "../context";
import type { DocCommandState } from "../engine/protocol";
import type { DocCommandOutcome } from "../engine/client";
import { mount } from "./index";
import { BAR_COMMANDS } from "./spec";
import { barText } from "./strings";

const INITIAL: DxStateValue = {
  mode: "pagina",
  look: null,
  readonly: false,
  tab: null,
  hf: false,
  tool: null,
  dock: null,
  zoom: 1,
  ink: "light",
  selectedObject: null,
  broken: false,
};

const SEL = { anchor: { story: "body", path: [0], off: 0 }, focus: { story: "body", path: [0], off: 0 } } as unknown as DocCommandOutcome["selection"];

function engineState(over: Partial<DocCommandState> = {}): DocCommandState {
  return {
    format: { bold: false, italic: false, font: "Calibri", size: 11 },
    para: { align: "left", list: null, level: 0, indent: 0, lineSpacing: 1.15 } as DocCommandState["para"],
    undo: true,
    redo: false,
    track: false,
    table: false,
    selection: true,
    disabled: [],
    revision: 1,
    ...over,
  };
}

/** Una parte montata sopra un documento finto: i comandi dati, lo stato che il motore risponde. */
function setup(initial: Partial<DxStateValue> = {}) {
  let now = engineState();
  const sent: { command: string; params?: unknown }[] = [];
  const paneListeners = new Set<() => void>();
  const doc = {
    cmd: vi.fn(async (command: string, params?: unknown): Promise<DocCommandOutcome> => {
      sent.push(params === undefined ? { command } : { command, params });
      const result = command === "styles.list"
        ? [{ id: "Heading1", name: "heading 1", kind: "paragraph", quick: true }, { id: "Strong", name: "Strong", kind: "character", quick: true }]
        : null;
      return { result, pageCount: 1, dirtyPages: [], selection: SEL, also: [], caret: null, rects: [], revision: 2, geometry: "a" };
    }),
    state: vi.fn(async (_ids: readonly string[]) => now),
    undo: vi.fn(async () => ({ result: null, pageCount: 1, dirtyPages: [], selection: SEL, also: [], caret: null, rects: [], revision: 2, geometry: "a" })),
    display: vi.fn(),
    hit: vi.fn(),
    caret: vi.fn(),
    pageCount: () => 1,
    subscribe: () => () => {},
  } as unknown as DocumentHandle & { cmd: ReturnType<typeof vi.fn>; state: ReturnType<typeof vi.fn>; undo: ReturnType<typeof vi.fn> };
  const root = document.createElement("div");
  const scroller = document.createElement("div");
  scroller.tabIndex = -1;
  const ime = document.createElement("textarea");
  root.append(scroller, ime);
  document.body.append(root);
  const pane: PaneState = {
    selection: () => SEL,
    also: () => [],
    setSelection: () => {
      for (const listener of paneListeners) listener();
    },
    scroller,
    focused: () => false,
    caret: () => null,
    view: () => ({ u: 1, tops: [0], widths: [595], heights: [800] }),
    subscribe(listener) {
      paneListeners.add(listener);
      return () => paneListeners.delete(listener);
    },
  };
  const handle: PartContextHandle = createPartContext({
    doc,
    file: {} as never,
    pane,
    painter: {} as never,
    layers: { root, content: scroller, marks: scroller, chrome: root, ime } as never,
    shell: { requestMode: vi.fn(), requestLook: vi.fn(), showPanel: vi.fn() },
    initial: { ...INITIAL, ...initial },
    dev: true,
  });
  const failures = handle.mountParts([{ name: "bar", mount }]);
  expect(failures).toEqual([]);
  const bar = root.querySelector<HTMLElement>(".dx-bar")!;
  const btn = (id: string) => bar.querySelector<HTMLElement>(`[data-c="${id}"]`)!;
  return {
    doc,
    sent,
    root,
    scroller,
    ime,
    bar,
    btn,
    handle,
    ctx: handle.context,
    setEngine(over: Partial<DocCommandState>) {
      now = engineState(over);
    },
    select: () => pane.setSelection(SEL),
  };
}

const loaded = (t: ReturnType<typeof setup>) => vi.waitFor(() => expect(t.btn("undo").getAttribute("aria-disabled")).toBe("false"));

const press = (target: EventTarget, key: string, mods: { ctrl?: boolean; alt?: boolean; shift?: boolean } = {}) => {
  const event = new KeyboardEvent("keydown", { key, ctrlKey: mods.ctrl ?? false, altKey: mods.alt ?? false, shiftKey: mods.shift ?? false, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("il vassoio del documento (T27)", () => {
  it("si monta in cima al riquadro e chiede al motore lo stato dei suoi comandi", async () => {
    const t = setup();
    expect(t.root.firstElementChild).toBe(t.bar);
    await loaded(t);
    expect(t.doc.state).toHaveBeenCalledWith(BAR_COMMANDS);
    expect(t.btn("b").getAttribute("aria-pressed")).toBe("false");
    expect(t.handle.offers.zones()).toContain(t.bar);
  });

  it("ogni voce dà il suo comando alla selezione, e dopo lo stato si rilegge", async () => {
    const t = setup();
    await loaded(t);
    const asked = t.doc.state.mock.calls.length;
    t.setEngine({ format: { bold: true } });
    t.btn("b").click();
    t.btn("al-c").click();
    expect(t.sent).toEqual([{ command: "format.bold" }, { command: "para.align", params: { value: "center" } }]);
    await vi.waitFor(() => expect(t.btn("b").getAttribute("aria-pressed")).toBe("true"));
    expect(t.doc.state.mock.calls.length).toBeGreaterThan(asked);
  });

  it("lo stato segue la selezione del riquadro", async () => {
    const t = setup();
    await loaded(t);
    t.setEngine({ para: { align: "right", list: null, level: 0, indent: 0, lineSpacing: 1 } as DocCommandState["para"] });
    t.select();
    await vi.waitFor(() => expect(t.btn("al-r").getAttribute("aria-pressed")).toBe("true"));
    expect(t.btn("al-l").getAttribute("aria-pressed")).toBe("false");
  });

  it("un comando che il motore non farebbe partire è spento", async () => {
    const t = setup({ tab: "insert" });
    t.setEngine({ disabled: ["references.footnote"] });
    await loaded(t);
    expect(t.btn("fn").getAttribute("aria-disabled")).toBe("true");
    t.btn("fn").click();
    expect(t.sent).toEqual([]);
  });

  it("in sola lettura e con il file rotto le voci sono spente, e col file rotto il motore non si interroga", async () => {
    const t = setup();
    await loaded(t);
    t.ctx.state.set({ readonly: true });
    await vi.waitFor(() => expect(t.btn("b").getAttribute("aria-disabled")).toBe("true"));
    t.btn("b").click();
    expect(t.sent).toEqual([]);
    t.ctx.state.set({ readonly: false, broken: true });
    const asked = t.doc.state.mock.calls.length;
    t.select();
    await new Promise((r) => setTimeout(r, 40));
    expect(t.doc.state.mock.calls.length).toBe(asked);
    expect(t.btn("b").getAttribute("aria-disabled")).toBe("true");
  });

  it("una risposta vecchia non copre quella nuova", async () => {
    const t = setup();
    await loaded(t);
    let late: (s: DocCommandState) => void = () => {};
    t.doc.state.mockImplementationOnce(() => new Promise<DocCommandState>((r) => (late = r)));
    t.select();
    await vi.waitFor(() => expect(t.doc.state).toHaveBeenCalledTimes(2));
    t.setEngine({ format: { bold: true } });
    t.select();
    await vi.waitFor(() => expect(t.btn("b").getAttribute("aria-pressed")).toBe("true"));
    late(engineState({ format: { bold: false } }));
    await new Promise((r) => setTimeout(r, 20));
    expect(t.btn("b").getAttribute("aria-pressed")).toBe("true");
  });

  it("gli stili del menu vengono dal documento, solo quelli di paragrafo della galleria", async () => {
    const t = setup();
    await loaded(t);
    t.btn("style").click();
    await vi.waitFor(() => expect(t.sent.map((s) => s.command)).toContain("styles.list"));
  });

  it("in Lettura il vassoio lo dice al posto dei comandi", async () => {
    const t = setup();
    await loaded(t);
    t.ctx.state.set({ mode: "lettura" });
    await vi.waitFor(() => expect(t.bar.querySelector(".of-say")?.textContent).toContain(barText("reading")));
    t.ctx.state.set({ mode: "pagina" });
    await vi.waitFor(() => expect(t.bar.querySelector(".of-say")?.textContent ?? "").toBe(""));
  });

  it("le azioni per la shell hanno gli id dell'editor ricco e lo stesso stato", async () => {
    const t = setup();
    t.setEngine({ format: { bold: true } });
    await loaded(t);
    const actions = t.handle.offers.actions()!;
    expect(actions.state("markdown.bold")).toEqual({ enabled: true, active: true });
    expect(actions.state("rich.align.left")).toEqual({ enabled: true, active: true });
    expect(actions.state("text.undo")).toEqual({ enabled: true, active: null });
    expect(actions.chord("markdown.bold")).toBe("Mod-b");
    expect(actions.has("rich.table")).toBe(false);
    expect(actions.run("rich.line.2")).toBe(true);
    expect(t.sent).toEqual([{ command: "para.lineSpacing", params: { value: 2 } }]);
    expect(actions.run("text.undo")).toBe(true);
    expect(t.doc.undo).toHaveBeenCalledWith(-1);
    t.ctx.state.set({ readonly: true });
    expect(actions.state("markdown.bold").enabled).toBe(false);
    expect(actions.run("markdown.bold")).toBe(false);
  });

  it("le scorciatoie col fuoco nel documento, non nei campi né nel vassoio né in sola lettura", async () => {
    const t = setup();
    await loaded(t);
    expect(press(t.scroller, "b", { ctrl: true }).defaultPrevented).toBe(true);
    expect(press(t.scroller, "f", { ctrl: true, alt: true }).defaultPrevented).toBe(true);
    expect(t.sent).toEqual([{ command: "format.bold" }, { command: "references.footnote", params: {} }]);
    const field = document.createElement("input");
    t.root.append(field);
    expect(press(field, "b", { ctrl: true }).defaultPrevented).toBe(false);
    expect(press(t.btn("i"), "i", { ctrl: true }).defaultPrevented).toBe(false);
    // Chi scrive ha il fuoco nel campo nascosto: lì valgono come nel documento.
    expect(press(t.ime, "b", { ctrl: true }).defaultPrevented).toBe(true);
    expect(t.sent.splice(2)).toEqual([{ command: "format.bold" }]);
    t.ctx.state.set({ readonly: true });
    expect(press(t.scroller, "b", { ctrl: true }).defaultPrevented).toBe(false);
    expect(t.sent).toHaveLength(2);
  });

  it("Ctrl+Z col fuoco nel vassoio annulla nel documento", async () => {
    const t = setup();
    await loaded(t);
    expect(press(t.btn("b"), "z", { ctrl: true }).defaultPrevented).toBe(true);
    expect(t.doc.undo).toHaveBeenCalledWith(-1);
  });

  it("Registra acceso si vede nella banda di stato", async () => {
    const t = setup();
    await loaded(t);
    expect(t.handle.offers.status()).toEqual([]);
    t.setEngine({ track: true });
    t.select();
    await vi.waitFor(() => expect(t.handle.offers.status().map((s) => s.id)).toEqual(["tracking"]));
  });

  it("smontato, il vassoio se ne va e non chiede più niente", async () => {
    const t = setup();
    await loaded(t);
    t.handle.close();
    expect(t.root.querySelector(".dx-bar")).toBeNull();
    const asked = t.doc.state.mock.calls.length;
    t.select();
    await new Promise((r) => setTimeout(r, 40));
    expect(t.doc.state.mock.calls.length).toBe(asked);
    expect(t.handle.offers.actions()).toBeNull();
  });
});
