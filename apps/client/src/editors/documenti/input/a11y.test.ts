// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DxPartContext, PaneView } from "../context";
import { A11Y_DEBOUNCE_MS, mountA11y } from "./a11y";

/** Una pagina con una riga sola. */
const pageOf = (text: string) => ({ w: 595, h: 800, skip: 0, d: [{ k: "g", cl: [[10, 20, text]] }] });

function setup() {
  const docs = new Set<(opened: boolean) => void>();
  const panes = new Set<() => void>();
  const flow = document.createElement("div");
  const scroller = document.createElement("div");
  Object.defineProperty(scroller, "clientHeight", { value: 400 });
  const texts = ["prima", "seconda", "terza"];
  let view: PaneView = { u: 1, tops: [0, 1000, 2000], widths: [595, 595, 595], heights: [800, 800, 800] };
  const display = vi.fn(async (page: number) => ({ list: pageOf(texts[page]!), revision: 1 }));
  const ctx = {
    layers: { flow },
    signal: new AbortController().signal,
    doc: {
      display,
      pageCount: () => texts.length,
      subscribe: (listener: (opened: boolean) => void) => {
        docs.add(listener);
        return () => docs.delete(listener);
      },
    },
    pane: {
      scroller,
      view: () => view,
      subscribe: (listener: () => void) => {
        panes.add(listener);
        return () => panes.delete(listener);
      },
    },
  } as unknown as DxPartContext;
  const stop = mountA11y(ctx);
  return {
    texts,
    display,
    stop,
    listeners: () => docs.size + panes.size,
    lines: () => [...flow.querySelectorAll("p")].map((p) => p.textContent),
    changed: () => docs.forEach((listener) => listener(false)),
    moved: () => panes.forEach((listener) => listener()),
    zoom: (u: number) => (view = { ...view, u }),
    settle: () => vi.advanceTimersByTimeAsync(A11Y_DEBOUNCE_MS),
  };
}

describe("la copia per i lettori di schermo", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("si rifà quando il documento cambia, chiunque l'abbia cambiato", async () => {
    const t = setup();
    await t.settle();
    expect(t.lines()).toEqual(["prima", "seconda"]);
    // Un comando della barra o un altro riquadro: qui non passa nessun tasto.
    t.texts[0] = "cambiata";
    t.changed();
    await t.settle();
    expect(t.lines()).toEqual(["cambiata", "seconda"]);
    t.stop();
  });

  it("dice le pagine che lo zoom porta in vista, e il cursore da solo non fa rileggere niente", async () => {
    const t = setup();
    await t.settle();
    t.display.mockClear();
    t.moved();
    await t.settle();
    expect(t.display).not.toHaveBeenCalled();
    t.zoom(0.3);
    t.moved();
    await t.settle();
    expect(t.lines()).toEqual(["prima", "seconda", "terza"]);
    t.stop();
  });

  it("alla chiusura non ascolta più e non scrive", async () => {
    const t = setup();
    t.stop();
    expect(t.listeners()).toBe(0);
    await t.settle();
    expect(t.display).not.toHaveBeenCalled();
  });
});
