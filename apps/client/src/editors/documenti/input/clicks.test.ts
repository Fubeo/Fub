// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DxPartContext } from "../context";
import type { DocPos, DocSelection } from "../engine/protocol";
import { mountClicks } from "./clicks";

const at = (off: number): DocPos => ({ story: "body", path: [0], off });

/** La carta finta: la lettera sotto il puntatore è la sua `x`; i fotogrammi partono a mano. */
function setup() {
  const stage = document.createElement("div");
  const scroller = document.createElement("div");
  const ime = document.createElement("textarea");
  let down: (e: PointerEvent) => boolean = () => false;
  let selection: DocSelection = { anchor: at(0), focus: at(0) };
  // `hold` tiene in sospeso le risposte del motore.
  let gate: Promise<void> = Promise.resolve();
  const ctx = {
    layers: { stage, ime },
    pane: { scroller, view: () => ({ u: 1, tops: [0], widths: [600], heights: [800] }), selection: () => selection },
    state: { get: () => ({ tool: null }) },
    pointer: { claim: (_: number, take: typeof down) => ((down = take), () => {}) },
    doc: {
      hit: async (_page: number, x: number) => (await gate, at(x)),
      cmd: async (_command: string, p: { pos: DocPos; extend?: boolean }) => {
        selection = { anchor: p.extend ? selection.anchor : p.pos, focus: p.pos };
      },
    },
  } as unknown as DxPartContext;
  const stop = mountClicks(ctx);
  const event = (type: string, x: number) => new PointerEvent(type, { clientX: x, clientY: 10, button: 0, pointerType: "mouse", pointerId: 1 });
  return {
    stop,
    down: (x: number) => void down(event("pointerdown", x)),
    fire: (type: string, x: number) => void stage.dispatchEvent(event(type, x)),
    range: () => [selection.anchor.off, selection.focus.off],
    hold: () => {
      let open = (): void => {};
      gate = new Promise((r) => (open = r));
      return () => open();
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", () => (id += 1));
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => vi.unstubAllGlobals());

describe("la scelta col puntatore", () => {
  it("rilasciando prima del fotogramma l'ultimo tratto vale", async () => {
    const t = setup();
    t.down(10);
    await settle();
    t.fire("pointermove", 90);
    t.fire("pointerup", 90);
    await settle();
    expect(t.range()).toEqual([10, 90]);
  });

  it("un trascinamento più svelto del motore sceglie lo stesso", async () => {
    const t = setup();
    const open = t.hold();
    t.down(10);
    t.fire("pointermove", 90);
    t.fire("pointerup", 90);
    open();
    await settle();
    expect(t.range()).toEqual([10, 90]);
  });

  it("un clic nuovo, o il gesto annullato, chiude quello prima", async () => {
    const t = setup();
    const open = t.hold();
    t.down(10);
    t.fire("pointermove", 90);
    t.fire("pointerup", 90);
    t.down(40);
    t.fire("pointerup", 40);
    open();
    await settle();
    expect(t.range()).toEqual([40, 40]);
    t.down(200);
    await settle();
    t.fire("pointermove", 300);
    t.fire("pointercancel", 300);
    await settle();
    expect(t.range()).toEqual([200, 200]);
  });
});
