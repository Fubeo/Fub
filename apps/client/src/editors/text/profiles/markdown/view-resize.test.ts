import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";
import { observeResize } from "./view-resize";

class FakeObserver {
  static made: FakeObserver[] = [];
  readonly watched = new Set<Element>();
  constructor(readonly callback: (entries: Array<{ target: Element; borderBoxSize?: Array<{ blockSize: number }> }>) => void) { FakeObserver.made.push(this); }
  observe(element: Element) { this.watched.add(element); }
  unobserve(element: Element) { this.watched.delete(element); }
  disconnected = false;
  disconnect() { this.watched.clear(); this.disconnected = true; }
}

describe("observeResize", () => {
  afterEach(() => { vi.unstubAllGlobals(); FakeObserver.made = []; });

  it("un osservatore per vista, che rimisura la vista e lascia gli elementi smontati", () => {
    vi.stubGlobal("ResizeObserver", FakeObserver);
    const requestMeasure = vi.fn();
    const view = { requestMeasure } as unknown as EditorView;
    const other = { requestMeasure: vi.fn() } as unknown as EditorView;
    const elements = [0, 1, 2].map(() => ({}) as Element);
    const stops = elements.map((element) => observeResize(view, element));
    observeResize(other, {} as Element);
    expect(FakeObserver.made.length).toBe(2);
    const [shared] = FakeObserver.made;
    expect(shared!.watched.size).toBe(3);
    shared!.callback([]);
    expect(requestMeasure).toHaveBeenCalledTimes(1);
    stops[1]!();
    expect([...shared!.watched]).toEqual([elements[0], elements[2]]);
  });

  it("passa l'altezza nuova a chi la chiede, e smette allo smontaggio", () => {
    vi.stubGlobal("ResizeObserver", FakeObserver);
    const view = { requestMeasure: vi.fn() } as unknown as EditorView;
    const a = {} as Element;
    const b = {} as Element;
    const heights: number[] = [];
    const stop = observeResize(view, a, (height) => heights.push(height));
    observeResize(view, b);
    const [shared] = FakeObserver.made;
    shared!.callback([{ target: a, borderBoxSize: [{ blockSize: 42 }] }, { target: b, borderBoxSize: [{ blockSize: 7 }] }]);
    expect(heights).toEqual([42]);
    stop();
    shared!.callback([{ target: a, borderBoxSize: [{ blockSize: 50 }] }]);
    expect(heights).toEqual([42]);
  });

  it("smontato l'ultimo elemento l'osservatore si scollega, e il prossimo ne apre uno nuovo", () => {
    vi.stubGlobal("ResizeObserver", FakeObserver);
    const view = { requestMeasure: vi.fn() } as unknown as EditorView;
    const stopA = observeResize(view, {} as Element);
    const stopB = observeResize(view, {} as Element);
    const [first] = FakeObserver.made;
    stopA();
    stopA();
    expect(first!.disconnected).toBe(false);
    stopB();
    expect(first!.disconnected).toBe(true);
    observeResize(view, {} as Element);
    expect(FakeObserver.made.length).toBe(2);
  });
});
