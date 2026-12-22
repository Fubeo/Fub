// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DxPartContext, DxStateValue } from "../context";
import type { DocSelection } from "../engine/protocol";
import { createPainter } from "./painter";
import { docBarSpec, type BarDeps } from "./spec";

const sel = (from: number, to: number): DocSelection =>
  ({ anchor: { story: "body", path: [0], off: from }, focus: { story: "body", path: [0], off: to } }) as unknown as DocSelection;

const closers: (() => void)[] = [];

/** Un riquadro finto; `shared` è il documento, che due riquadri possono dividere. */
function setup({ copies = true, shared = {} }: { copies?: boolean; shared?: object } = {}) {
  const root = document.createElement("div");
  const stage = document.createElement("div");
  const ime = document.createElement("textarea");
  root.append(stage, ime);
  document.body.append(root);
  const states = new Set<() => void>();
  const docs = new Set<(opened: boolean) => void>();
  const picks = new Set<(pick: { clicks: number }) => void>();
  let now = sel(0, 4);
  let editable = true;
  let gate: Promise<void> = Promise.resolve();
  const run = vi.fn(async (command: string) => (await gate, command !== "edit.copyFormat" || copies));
  const changed = vi.fn();
  const ctx = {
    layers: { root, stage, ime },
    keys: { depth: () => 0 },
    bus: { on: (_: string, l: (pick: { clicks: number }) => void) => (picks.add(l), () => picks.delete(l)) },
    doc: { shared, state: async () => (await gate, {}), subscribe: (l: (opened: boolean) => void) => (docs.add(l), () => docs.delete(l)) },
    pane: { selection: () => now },
    state: { get: () => ({ selectedObject: null }) as DxStateValue, subscribe: (l: () => void) => (states.add(l), () => states.delete(l)) },
  } as unknown as DxPartContext;
  const painter = createPainter(ctx, { editable: () => editable, run, changed });
  closers.push(() => {
    painter.dispose();
    root.remove();
  });
  return {
    painter,
    run,
    changed,
    stage,
    root,
    ime,
    pasted: () => run.mock.calls.filter(([command]) => command === "edit.pasteFormat").length,
    /** La selezione cambia e basta, come da Trova o da un commento. */
    select(next: DocSelection) {
      now = next;
    },
    /** Una scelta col mouse: il gesto, e poi la risposta del motore che la dà per finita. */
    pick(next: DocSelection, clicks = 1, shiftKey = false, meanwhile = (): void => {}) {
      stage.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, shiftKey }));
      stage.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, shiftKey }));
      meanwhile();
      now = next;
      for (const l of picks) l({ clicks });
    },
    key: (type: string, key: string, mods: KeyboardEventInit = {}, target: HTMLElement = ime) =>
      target.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...mods })),
    lock() {
      editable = false;
      for (const l of states) l();
    },
    document(opened: boolean) {
      for (const l of docs) l(opened);
    },
    /** Tiene in sospeso le risposte del motore. */
    hold() {
      let open = (): void => {};
      gate = new Promise((r) => (open = r));
      return () => open();
    },
    listeners: () => picks.size + states.size + docs.size,
    async arm() {
      painter.toggle();
      await vi.advanceTimersByTimeAsync(0);
    },
    settle: () => vi.advanceTimersByTimeAsync(1000),
  };
}

describe("copia formato", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    for (const close of closers.splice(0)) close();
    vi.useRealTimers();
  });

  it("dà l'aspetto preso alla prossima scelta col mouse, una volta sola", async () => {
    const t = setup();
    await t.arm();
    expect(t.painter.armed()).toBe(true);
    expect(t.run).toHaveBeenCalledWith("edit.copyFormat", undefined, { stay: true });
    t.pick(sel(6, 6));
    await t.settle();
    expect(t.pasted()).toBe(0);
    t.pick(sel(6, 9));
    await t.settle();
    expect(t.pasted()).toBe(1);
    expect(t.painter.armed()).toBe(false);
    t.pick(sel(10, 12));
    await t.settle();
    expect(t.pasted()).toBe(1);
  });

  it("una selezione messa da altri non riceve niente, e il pennello resta in mano", async () => {
    const t = setup();
    await t.arm();
    // Trova, un commento, una revisione: nessun gesto.
    t.select(sel(6, 9));
    await t.settle();
    // Annulla coi tasti, e Invio nel campo di Trova.
    t.key("keydown", "Control", { ctrlKey: true });
    t.key("keydown", "z", { ctrlKey: true });
    t.select(sel(10, 14));
    t.key("keyup", "Control");
    const field = document.createElement("input");
    t.root.append(field);
    t.key("keydown", "ArrowLeft", { shiftKey: true }, field);
    t.select(sel(20, 24));
    t.key("keyup", "Shift", {}, field);
    await t.settle();
    // Cambiata mentre si aspettava il terzo clic.
    t.pick(sel(30, 34), 2);
    t.select(sel(40, 44));
    await t.settle();
    expect(t.pasted()).toBe(0);
    expect(t.painter.armed()).toBe(true);
  });

  it("dopo un doppio clic aspetta il terzo, anche lento", async () => {
    const t = setup();
    await t.arm();
    t.pick(sel(6, 9), 2);
    await vi.advanceTimersByTimeAsync(400);
    expect(t.pasted()).toBe(0);
    t.pick(sel(0, 40), 3);
    await vi.advanceTimersByTimeAsync(400);
    expect(t.pasted()).toBe(0);
    await t.settle();
    expect(t.pasted()).toBe(1);
  });

  it("con la tastiera aspetta che il Maiusc si alzi e che il motore abbia finito", async () => {
    const t = setup();
    await t.arm();
    t.key("keydown", "Shift", { shiftKey: true });
    t.key("keydown", "ArrowRight", { shiftKey: true });
    t.select(sel(0, 5));
    await t.settle();
    expect(t.pasted()).toBe(0);
    const open = t.hold();
    t.key("keydown", "ArrowRight", { shiftKey: true });
    t.key("keyup", "Shift");
    await t.settle();
    expect(t.pasted()).toBe(0);
    t.select(sel(0, 6));
    open();
    await t.settle();
    expect(t.pasted()).toBe(1);

    // Un Maiusc e freccia che non sceglie niente (in fondo al testo) non dà.
    await t.arm();
    t.key("keydown", "ArrowRight", { shiftKey: true });
    t.key("keyup", "Shift");
    await t.settle();
    expect(t.painter.armed()).toBe(true);
    // Ctrl+A è una scelta intera.
    t.key("keydown", "a", { ctrlKey: true });
    t.select(sel(0, 80));
    await t.settle();
    expect(t.pasted()).toBe(2);
  });

  it("col Maiusc e il mouse la scelta si allunga finché il Maiusc è giù", async () => {
    const t = setup();
    await t.arm();
    t.pick(sel(0, 9), 1, true);
    await t.settle();
    expect(t.pasted()).toBe(0);
    t.pick(sel(0, 14), 1, true);
    t.key("keyup", "Shift");
    await t.settle();
    expect(t.pasted()).toBe(1);
  });

  it("col Maiusc alzato prima che il motore risponda la scelta è già intera", async () => {
    const t = setup();
    await t.arm();
    t.pick(sel(0, 9), 1, true, () => t.key("keyup", "Shift"));
    await t.settle();
    expect(t.pasted()).toBe(1);
  });

  it("allungata coi tasti e riportata com'era, la scelta fatta col Maiusc e il mouse vale lo stesso", async () => {
    const t = setup();
    await t.arm();
    t.pick(sel(0, 9), 1, true);
    t.key("keydown", "ArrowRight", { shiftKey: true });
    t.select(sel(0, 10));
    t.key("keydown", "ArrowLeft", { shiftKey: true });
    t.select(sel(0, 9));
    t.key("keyup", "Shift");
    await t.settle();
    expect(t.pasted()).toBe(1);
  });

  it("si posa con un secondo tocco, con Esc e quando non si scrive più", async () => {
    const t = setup();
    await t.arm();
    t.painter.toggle();
    expect(t.painter.armed()).toBe(false);

    await t.arm();
    const heard = vi.fn();
    t.root.addEventListener("keydown", heard);
    t.key("keydown", "Escape", {}, t.stage);
    expect(t.painter.armed()).toBe(false);
    expect(heard).not.toHaveBeenCalled();

    await t.arm();
    t.lock();
    expect(t.painter.armed()).toBe(false);
    t.pick(sel(6, 9));
    await t.settle();
    expect(t.pasted()).toBe(0);
  });

  it("un secondo tocco prima che l'aspetto arrivi lo posa, e la risposta tardiva non lo rialza", async () => {
    const t = setup();
    const open = t.hold();
    t.painter.toggle();
    t.painter.toggle();
    open();
    await t.settle();
    expect(t.painter.armed()).toBe(false);
    expect(t.run).toHaveBeenCalledTimes(1);
    await t.arm();
    expect(t.painter.armed()).toBe(true);
  });

  it("di un documento ce n'è uno in mano solo: preso in un riquadro, si posa nell'altro", async () => {
    const shared = {};
    const [a, b, other] = [setup({ shared }), setup({ shared }), setup()];
    await a.arm();
    await other.arm();
    await b.arm();
    expect([a.painter.armed(), b.painter.armed(), other.painter.armed()]).toEqual([false, true, true]);
    expect(a.changed).toHaveBeenCalledTimes(2);
    // Anche se il primo lo sta ancora prendendo.
    b.painter.toggle();
    const open = a.hold();
    a.painter.toggle();
    await b.arm();
    open();
    await a.settle();
    expect([a.painter.armed(), b.painter.armed()]).toEqual([false, true]);
    // Chi si chiude senza averlo in mano non lo posa all'altro.
    a.painter.dispose();
    expect(b.painter.armed()).toBe(true);
  });

  it("un documento riaperto non ha più l'aspetto preso: il pennello si posa, una modifica no", async () => {
    const t = setup();
    await t.arm();
    t.document(false);
    expect(t.painter.armed()).toBe(true);
    t.document(true);
    expect(t.painter.armed()).toBe(false);
    t.pick(sel(6, 9));
    await t.settle();
    expect(t.pasted()).toBe(0);
  });

  it("chiuso col pennello in mano, o mentre lo prende, non dà niente e non ascolta più", async () => {
    const t = setup();
    await t.arm();
    t.pick(sel(6, 9), 2);
    t.painter.dispose();
    await t.settle();
    expect(t.pasted()).toBe(0);
    expect(t.listeners()).toBe(0);
    const late = setup();
    late.painter.toggle();
    late.painter.dispose();
    await late.settle();
    expect(late.painter.armed()).toBe(false);
  });

  it("non resta in mano se il motore non ha preso l'aspetto", async () => {
    const t = setup({ copies: false });
    await t.arm();
    expect(t.painter.armed()).toBe(false);
  });
});

describe("il pennello nel vassoio", () => {
  it("è l'unica modalità in mano: piegato, lo dice «Altri comandi»", () => {
    const spec = docBarSpec({ media: {} } as BarDeps, {} as Parameters<typeof docBarSpec>[1]);
    const held = spec.sections.flatMap((section) => section.items ?? []).filter((item) => typeof item !== "string" && "inHand" in item && item.inHand);
    expect(held.map((item) => (item as { id: string }).id)).toEqual(["painter"]);
  });
});
