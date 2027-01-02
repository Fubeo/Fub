import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listeners = vi.hoisted(() => new Map<string, Set<() => void>>());
vi.mock("../../state/kernel", () => ({
  onEvent: (type: string, listener: () => void) => {
    const set = listeners.get(type) ?? new Set();
    set.add(listener);
    listeners.set(type, set);
    return () => set.delete(listener);
  },
}));

import { ARRIVALS_SETTLE_MS, watchFileArrivals, watchFileDepartures } from "./file-arrivals";

const emit = (type: string): void => listeners.get(type)?.forEach((listener) => listener());

describe("i file che arrivano nel vault", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("avvisa una volta per gruppo di eventi, e smette con chi ascolta", () => {
    const arrived = vi.fn();
    const stop = watchFileArrivals(arrived);
    emit("entry_changed");
    emit("index_updated");
    emit("batch_ended");
    expect(arrived).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ARRIVALS_SETTLE_MS);
    expect(arrived).toHaveBeenCalledTimes(1);
    emit("document_renamed");
    stop();
    vi.advanceTimersByTime(ARRIVALS_SETTLE_MS);
    expect(arrived).toHaveBeenCalledTimes(1);
    expect([...listeners.values()].every((set) => set.size === 0)).toBe(true);
  });

  it("dei file che se ne vanno avvisa allo stesso modo, ma non a ogni salvataggio", () => {
    const left = vi.fn();
    const stop = watchFileDepartures(left);
    emit("entry_changed");
    emit("index_updated");
    vi.advanceTimersByTime(ARRIVALS_SETTLE_MS);
    expect(left).not.toHaveBeenCalled();
    emit("document_removed");
    emit("entry_removed");
    vi.advanceTimersByTime(ARRIVALS_SETTLE_MS);
    expect(left).toHaveBeenCalledTimes(1);
    stop();
    expect([...listeners.values()].every((set) => set.size === 0)).toBe(true);
  });
});
