import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";
import { observeResize } from "./view-resize";

class FakeObserver {
  static made: FakeObserver[] = [];
  readonly watched = new Set<Element>();
  constructor(readonly callback: () => void) { FakeObserver.made.push(this); }
  observe(element: Element) { this.watched.add(element); }
  unobserve(element: Element) { this.watched.delete(element); }
  disconnect() { this.watched.clear(); }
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
    shared!.callback();
    expect(requestMeasure).toHaveBeenCalledTimes(1);
    stops[1]!();
    expect([...shared!.watched]).toEqual([elements[0], elements[2]]);
  });
});
