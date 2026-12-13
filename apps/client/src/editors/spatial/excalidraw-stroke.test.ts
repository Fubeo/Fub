import { beforeEach, describe, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({
  value: "hand" as unknown,
  fail: false,
  written: [] as unknown[],
  changed: null as ((event: { key: string }) => void) | null,
  notes: [] as string[],
  /// Se c'è, le letture aspettano lei: il valore è quello di quando partono.
  gate: null as Promise<void> | null,
  readFail: false,
  /// Se c'è, gira subito dopo ogni scrittura riuscita.
  afterWrite: null as (() => void) | null,
  handlers: new Set<(event: { key: string }) => void>(),
}));
vi.mock("../../host/query", () => ({
  settings: async () => {
    const value = host.value;
    if (host.gate) await host.gate;
    if (host.readFail) throw new Error("impostazioni spente");
    return [{ spec: { key: "draw.excalidraw-stroke" }, value }];
  },
}));
vi.mock("../../host/ipc", () => ({
  api: {
    setSetting: async (_key: string, value: unknown) => {
      if (host.fail) throw new Error("disco pieno");
      host.written.push(value);
      host.value = value;
      host.afterWrite?.();
    },
  },
}));
vi.mock("../../state/kernel", () => ({
  // Ogni disegno ascolta per conto suo: `host.changed` lo dice a tutti.
  onEvent: (_name: string, handler: (event: { key: string }) => void) => {
    host.handlers.add(handler);
    host.changed = (event) => {
      for (const h of [...host.handlers]) h(event);
    };
    return () => {
      host.handlers.delete(handler);
      if (host.handlers.size === 0) host.changed = null;
    };
  },
}));
vi.mock("../../ui/notify", () => ({ notify: (text: string) => host.notes.push(text) }));

const { currentExcalidrawStroke, saveExcalidrawStroke, strokeOf, watchExcalidrawStroke } = await import("./excalidraw-stroke");

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("il tratto dei disegni di Excalidraw", () => {
  beforeEach(() => {
    host.value = "hand";
    host.fail = false;
    host.written.length = 0;
    host.notes.length = 0;
    host.gate = null;
    host.readFail = false;
    host.afterWrite = null;
  });

  it("un cambio dalle Impostazioni arriva a tutti i disegni aperti", async () => {
    host.value = "hand";
    const one: string[] = [];
    const two: string[] = [];
    const stopOne = watchExcalidrawStroke((s) => one.push(s));
    const stopTwo = watchExcalidrawStroke((s) => two.push(s));
    await settle();
    host.value = "clean";
    // Ogni disegno ascolta il cambio e rilegge: partono due letture insieme.
    host.changed!({ key: "draw.excalidraw-stroke" });
    await settle();
    await settle();
    expect(one[one.length - 1]).toBe("clean");
    expect(two[two.length - 1]).toBe("clean");
    stopOne();
    stopTwo();
  });

  it("una scelta che non si scrive torna all'ultimo tratto scritto anche senza le impostazioni", async () => {
    host.value = "hand";
    const seen: string[] = [];
    const stop = watchExcalidrawStroke((s) => seen.push(s));
    await settle();
    host.fail = true;
    host.readFail = true;
    saveExcalidrawStroke("clean");
    for (let i = 0; i < 4; i++) await settle();
    expect(currentExcalidrawStroke()).toBe("hand");
    expect(seen[seen.length - 1]).toBe("hand");
    stop();
  });

  it("il cambio annunciato da una scrittura mentre un'altra è in fila non riporta il tratto indietro", async () => {
    host.value = "hand";
    const seen: string[] = [];
    const stop = watchExcalidrawStroke((s) => seen.push(s));
    await settle();
    saveExcalidrawStroke("clean");
    saveExcalidrawStroke("hand");
    // La prima scrittura arriva e si annuncia mentre la seconda è in fila.
    await Promise.resolve();
    await Promise.resolve();
    host.changed!({ key: "draw.excalidraw-stroke" });
    for (let i = 0; i < 6; i++) await settle();
    expect(host.written).toEqual(["clean", "hand"]);
    expect(currentExcalidrawStroke()).toBe("hand");
    expect(seen[seen.length - 1]).toBe("hand");
    stop();
  });

  it("una lettura partita prima di una scelta non la disfa", async () => {
    saveExcalidrawStroke("hand");
    let open!: () => void;
    host.gate = new Promise((resolve) => (open = resolve));
    host.value = "hand";
    const seen: string[] = [];
    const stop = watchExcalidrawStroke((s) => seen.push(s));
    saveExcalidrawStroke("clean");
    host.gate = null;
    // La scrittura finisce prima che la lettura lenta torni: non c'è più
    // niente in fila, e la lettura dice ancora il valore di prima.
    for (let i = 0; i < 3; i++) await settle();
    expect(host.written[host.written.length - 1]).toBe("clean");
    open();
    await settle();
    await settle();
    expect(currentExcalidrawStroke()).toBe("clean");
    expect(seen[seen.length - 1]).toBe("clean");
    expect(host.written[host.written.length - 1]).toBe("clean");
    stop();
  });

  it("due scelte di fila che non si scrivono lasciano il tratto che c'è su disco", async () => {
    host.value = "hand";
    const seen: string[] = [];
    const stop = watchExcalidrawStroke((s) => seen.push(s));
    await settle();
    host.fail = true;
    // La seconda parte da «Pulito», non dal disco: torna a ciò che il disco ha.
    saveExcalidrawStroke("clean");
    saveExcalidrawStroke("hand");
    for (let i = 0; i < 6; i++) await settle();
    expect(host.notes).toHaveLength(2);
    expect(currentExcalidrawStroke()).toBe("hand");
    expect(seen[seen.length - 1]).toBe("hand");
    stop();
  });

  it("una lettura partita fra due scelte non riporta quella di passaggio", async () => {
    host.value = "hand";
    const seen: string[] = [];
    const stop = watchExcalidrawStroke((s) => seen.push(s));
    await settle();
    let open!: () => void;
    // La prima scrittura si annuncia: la lettura che parte vede «Pulito»,
    // mentre «A mano» è ancora in fila.
    host.afterWrite = () => {
      host.afterWrite = null;
      host.gate = new Promise((resolve) => (open = resolve));
      host.changed!({ key: "draw.excalidraw-stroke" });
      host.gate = null;
    };
    saveExcalidrawStroke("clean");
    saveExcalidrawStroke("hand");
    for (let i = 0; i < 4; i++) await settle();
    expect(host.written).toEqual(["clean", "hand"]);
    open?.();
    for (let i = 0; i < 4; i++) await settle();
    expect(currentExcalidrawStroke()).toBe("hand");
    expect(seen[seen.length - 1]).toBe("hand");
    stop();
  });

  it("un cambio fatto altrove mentre si scrive si rilegge alla fine", async () => {
    host.value = "hand";
    const seen: string[] = [];
    const stop = watchExcalidrawStroke((s) => seen.push(s));
    await settle();
    // Un'altra finestra scrive «A mano» subito dopo la nostra scelta, e la
    // sua lettura torna mentre la nostra scrittura non ha ancora finito.
    host.afterWrite = () => {
      host.afterWrite = null;
      host.value = "hand";
      host.changed!({ key: "draw.excalidraw-stroke" });
    };
    saveExcalidrawStroke("clean");
    for (let i = 0; i < 6; i++) await settle();
    expect(currentExcalidrawStroke()).toBe("hand");
    expect(seen[seen.length - 1]).toBe("hand");
    stop();
  });

  it("un valore sconosciuto vale a mano", () => {
    expect(strokeOf("clean")).toBe("clean");
    expect(strokeOf("hand")).toBe("hand");
    expect(strokeOf("pulito")).toBe("hand");
    expect(strokeOf(undefined)).toBe("hand");
  });

  it("legge il valore, lo rilegge al suo cambio, e smette", async () => {
    host.value = "clean";
    const seen: string[] = [];
    const stop = watchExcalidrawStroke((s) => seen.push(s));
    await settle();
    expect(seen).toEqual(["clean"]);
    host.value = "hand";
    host.changed!({ key: "editor.altro" });
    await settle();
    expect(seen).toEqual(["clean"]);
    host.changed!({ key: "draw.excalidraw-stroke" });
    await settle();
    expect(seen).toEqual(["clean", "hand"]);
    stop();
    expect(host.changed).toBeNull();
  });

  it("scegliere lo dice subito ai disegni aperti e lo scrive", async () => {
    const seen: string[] = [];
    const stop = watchExcalidrawStroke((s) => seen.push(s));
    await settle();
    saveExcalidrawStroke("clean");
    expect(seen).toEqual(["hand", "clean"]);
    expect(currentExcalidrawStroke()).toBe("clean");
    await settle();
    expect(host.written).toEqual(["clean"]);
    stop();
  });

  it("una scrittura che non riesce lo dice e torna al tratto di prima", async () => {
    host.value = "hand";
    const seen: string[] = [];
    const stop = watchExcalidrawStroke((s) => seen.push(s));
    await settle();
    seen.length = 0;
    host.fail = true;
    const before = currentExcalidrawStroke();
    const other = before === "hand" ? "clean" : "hand";
    saveExcalidrawStroke(other);
    await settle();
    await settle();
    expect(seen).toEqual([other, before]);
    expect(currentExcalidrawStroke()).toBe(before);
    expect(host.notes).toHaveLength(1);
    expect(host.notes[0]).toContain("disco pieno");
    stop();
  });
});
