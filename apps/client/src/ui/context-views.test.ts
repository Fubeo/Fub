// Le view `context_menu`: ciò che ne diventa voce, i params che si mandano e i
// guasti che non si vedono.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UiNode, ViewSpec } from "../host/contract";

const fake = vi.hoisted(() => ({
  render: vi.fn(),
  action: vi.fn(),
  intents: vi.fn(),
}));
vi.mock("../host/ipc", () => ({ api: { renderView: fake.render, viewAction: fake.action } }));
vi.mock("./intents", () => ({ applyIntent: fake.intents }));

import { enterVaultVisit, leaveVaultVisit, treeDrawnFor } from "../state/store";
import { choicesOf, contextMenuItems, hasContextMenuViews, paramsFor, setContextMenuViews } from "./context-views";

const spec = (id: string, names: string[]): ViewSpec =>
  ({
    id,
    title: id,
    surface: "context_menu",
    refresh: [],
    follows: [],
    params: names.map((name) => ({ name, title: name, description: "", kind: "text", required: false })),
    icon: null,
    order: 0,
    open_by_default: false,
    preferred_size: null,
    closable: false,
  }) as unknown as ViewSpec;

const button = (label: string, action: string, intent = "neutral"): UiNode =>
  ({ node: "button", label, intent, action: { action, payload: { x: 1 } } }) as UiNode;

beforeEach(() => {
  vi.clearAllMocks();
  setContextMenuViews([]);
});

afterEach(() => {
  leaveVaultVisit();
  enterVaultVisit("");
  treeDrawnFor(undefined);
});

describe("view sulla superficie context_menu", () => {
  it("senza view non c'è niente da aspettare", async () => {
    expect(hasContextMenuViews()).toBe(false);
    expect(await contextMenuItems({ kind: "note", id: "a.md" })).toEqual([]);
    expect(fake.render).not.toHaveBeenCalled();
  });

  it("manda solo i params che la view dichiara", () => {
    const target = { kind: "folder", id: "Guida" } as const;
    expect(paramsFor(spec("v", ["target", "target_kind"]), target)).toEqual({ target: "Guida", target_kind: "folder" });
    expect(paramsFor(spec("v", ["target"]), target)).toEqual({ target: "Guida" });
    expect(paramsFor(spec("v", []), target)).toEqual({});
    expect(paramsFor(spec("v", ["altro"]), target)).toEqual({});
  });

  it("prende dall'albero solo ciò che si sceglie, nell'ordine, col tetto", () => {
    const tree = {
      node: "stack",
      dir: "vertical",
      gap: 0,
      children: [
        { node: "text", content: "ciao" },
        button("Uno", "a"),
        { node: "list", items: [{ node: "list_item", title: "Due", subtitle: null, action: { action: "b", payload: null }, selected: false }] },
        { node: "list_item", title: "Muta", subtitle: null, action: null, selected: false },
        button("Tre", "c", "danger"),
      ],
    } as unknown as UiNode;
    expect(choicesOf(tree).map((c) => [c.label, c.danger])).toEqual([["Uno", false], ["Due", false], ["Tre", true]]);
    const many = { node: "stack", dir: "vertical", gap: 0, children: Array.from({ length: 20 }, (_, i) => button(`b${i}`, "x")) } as unknown as UiNode;
    expect(choicesOf(many)).toHaveLength(8);
  });

  it("diventano voci che, scelte, tornano alla view col bersaglio", async () => {
    setContextMenuViews([spec("plug.menu", ["target"])]);
    fake.render.mockResolvedValue(button("Fai", "go"));
    fake.action.mockResolvedValue({ kind: "navigate", doc_id: "b.md" });
    const items = await contextMenuItems({ kind: "note", id: "a.md" });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ label: "Fai", separator: true });
    expect(fake.render).toHaveBeenCalledWith("plug.menu", undefined, { target: "a.md" });
    items[0]!.run!();
    await vi.waitFor(() => expect(fake.intents).toHaveBeenCalledWith({ kind: "navigate", doc_id: "b.md" }));
    expect(fake.action).toHaveBeenCalledWith("plug.menu", null, { target: "a.md" }, "go", { x: 1 }, []);
  });

  it("una view che sbaglia o non risponde non c'è, e le altre restano", async () => {
    vi.useFakeTimers();
    try {
      setContextMenuViews([spec("rotta", []), spec("muta", []), spec("buona", [])]);
      fake.render.mockImplementation(async (id: string) => {
        if (id === "rotta") throw new Error("no");
        if (id === "muta") return new Promise(() => {});
        return button("Ok", "ok");
      });
      const pending = contextMenuItems({ kind: "file", id: "x.png" });
      await vi.advanceTimersByTimeAsync(400);
      expect((await pending).map((i) => i.label)).toEqual(["Ok"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("con un vault aperto, renderView e viewAction ricevono il suo nome", async () => {
    enterVaultVisit("/A");
    setContextMenuViews([spec("plug.menu", ["target"])]);
    fake.render.mockResolvedValue(button("Fai", "go"));
    fake.action.mockResolvedValue({ kind: "navigate", doc_id: "b.md" });
    const items = await contextMenuItems({ kind: "note", id: "a.md" });
    expect(fake.render).toHaveBeenCalledWith("plug.menu", undefined, { target: "a.md" }, "/A");
    items[0]!.run!();
    await vi.waitFor(() => expect(fake.intents).toHaveBeenCalledWith({ kind: "navigate", doc_id: "b.md" }));
    expect(fake.action).toHaveBeenCalledWith("plug.menu", null, { target: "a.md" }, "go", { x: 1 }, [], "/A");
  });

  it("se il vault cambia mentre renderView risponde, non aggiunge voci", async () => {
    enterVaultVisit("/A");
    setContextMenuViews([spec("plug.menu", ["target"])]);
    let answer!: (node: UiNode) => void;
    fake.render.mockImplementationOnce(() => new Promise<UiNode>((resolve) => { answer = resolve; }));
    const pending = contextMenuItems({ kind: "note", id: "a.md" });
    leaveVaultVisit();
    enterVaultVisit("/B");
    answer(button("Fai", "go"));
    expect(await pending).toEqual([]);
  });

  it("mentre la finestra sta lasciando il vault, non aggiunge voci", async () => {
    enterVaultVisit("/A");
    leaveVaultVisit();
    setContextMenuViews([spec("plug.menu", ["target"])]);
    fake.render.mockResolvedValue(button("Fai", "go"));
    expect(await contextMenuItems({ kind: "note", id: "a.md" })).toEqual([]);
    expect(fake.render).not.toHaveBeenCalled();
  });

  it("una voce presa in /A non chiama viewAction dopo il passaggio a /B", async () => {
    enterVaultVisit("/A");
    setContextMenuViews([spec("plug.menu", ["target"])]);
    fake.render.mockResolvedValue(button("Fai", "go"));
    fake.action.mockResolvedValue({ kind: "navigate", doc_id: "b.md" });
    const items = await contextMenuItems({ kind: "note", id: "a.md" });
    expect(items).toHaveLength(1);
    leaveVaultVisit();
    enterVaultVisit("/B");
    items[0]!.run!();
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.action).not.toHaveBeenCalled();
    expect(fake.intents).not.toHaveBeenCalled();
  });

  it("se il vault cambia mentre viewAction risponde, applyIntent non parte; sullo stesso vault sì", async () => {
    enterVaultVisit("/A");
    setContextMenuViews([spec("plug.menu", ["target"])]);
    fake.render.mockResolvedValue(button("Fai", "go"));
    let answer!: (update: { kind: "navigate"; doc_id: string }) => void;
    fake.action.mockImplementationOnce(
      () => new Promise<{ kind: "navigate"; doc_id: string }>((resolve) => { answer = resolve; }),
    );
    const items = await contextMenuItems({ kind: "note", id: "a.md" });
    items[0]!.run!();
    leaveVaultVisit();
    enterVaultVisit("/B");
    answer({ kind: "navigate", doc_id: "b.md" });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.intents).not.toHaveBeenCalled();

    // Senza cambio di vault l'intento si applica una volta.
    let sameAnswer!: (update: { kind: "navigate"; doc_id: string }) => void;
    fake.action.mockImplementationOnce(
      () => new Promise<{ kind: "navigate"; doc_id: string }>((resolve) => { sameAnswer = resolve; }),
    );
    const stayed = await contextMenuItems({ kind: "note", id: "a.md" });
    stayed[0]!.run!();
    sameAnswer({ kind: "navigate", doc_id: "b.md" });
    await vi.waitFor(() => expect(fake.intents).toHaveBeenCalledTimes(1));
    expect(fake.intents).toHaveBeenCalledWith({ kind: "navigate", doc_id: "b.md" });
  });

  it("lasciare /A e riaprire /A conta come un cambio", async () => {
    enterVaultVisit("/A");
    setContextMenuViews([spec("plug.menu", ["target"])]);
    let renderAnswer!: (node: UiNode) => void;
    fake.render.mockImplementationOnce(() => new Promise<UiNode>((resolve) => { renderAnswer = resolve; }));
    const pending = contextMenuItems({ kind: "note", id: "a.md" });
    leaveVaultVisit();
    enterVaultVisit("/A");
    renderAnswer(button("Fai", "go"));
    expect(await pending).toEqual([]);

    fake.render.mockResolvedValue(button("Fai", "go"));
    const items = await contextMenuItems({ kind: "note", id: "a.md" });
    leaveVaultVisit();
    enterVaultVisit("/A");
    items[0]!.run!();
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.action).not.toHaveBeenCalled();

    let actionAnswer!: (update: { kind: "navigate"; doc_id: string }) => void;
    fake.action.mockImplementationOnce(
      () => new Promise<{ kind: "navigate"; doc_id: string }>((resolve) => { actionAnswer = resolve; }),
    );
    const fresh = await contextMenuItems({ kind: "note", id: "a.md" });
    fresh[0]!.run!();
    leaveVaultVisit();
    enterVaultVisit("/A");
    actionAnswer({ kind: "navigate", doc_id: "b.md" });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.intents).not.toHaveBeenCalled();
  });
});
