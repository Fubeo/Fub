// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SurfaceScrollLink, SurfaceScrollPoint } from "../editors/core/registry";
import { api } from "../host/ipc";
import { panes, type Pane } from "./document-controller-state";
import {
  _resetResumeForTest,
  _spotForTest,
  arriveSpots,
  captureOpenSpots,
  dropPendingResume,
  expectArrival,
  flushSpots,
  loadSpots,
  onResumed,
  RESUME_MAX_SPOTS,
  RESUME_SPOTS_KEY,
} from "./resume";

function fakePane(
  id: string,
  doc: string,
  initial: SurfaceScrollPoint | null,
): { runtime: Pane; follow: ReturnType<typeof vi.fn>; triggerScroll: () => void; setPoint: (p: SurfaceScrollPoint | null) => void } {
  let pt = initial;
  const scrollListeners = new Set<() => void>();
  const follow = vi.fn();
  const scrollLink: SurfaceScrollLink = {
    point: () => pt,
    follow,
    onScroll: (fn) => {
      scrollListeners.add(fn);
      return () => scrollListeners.delete(fn);
    },
  };
  const runtime = {
    id,
    shown: { k: "doc", doc },
    surface: { scrollLink },
  } as unknown as Pane;
  return {
    runtime,
    follow,
    triggerScroll: () => {
      for (const fn of scrollListeners) fn();
    },
    setPoint: (next) => {
      pt = next;
    },
  };
}

describe("state/resume (T9)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    panes.clear();
    _resetResumeForTest("spot");
  });

  afterEach(() => {
    panes.clear();
    _resetResumeForTest("spot");
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("con un filtro legge il punto solo dei documenti che lasciano il riquadro", () => {
    const stays = fakePane("main", "Note/Resta.md", { offset: 10, top: 0 });
    const goes = fakePane("side", "Note/Va.md", { offset: 20, top: 4 });
    const read = vi.spyOn(stays.runtime.surface!.scrollLink!, "point");
    panes.set("main", stays.runtime);
    panes.set("side", goes.runtime);

    captureOpenSpots((paneId) => paneId === "side");
    expect(read).not.toHaveBeenCalled();
    expect(_spotForTest("Note/Resta.md")).toBeUndefined();
    expect(_spotForTest("Note/Va.md")).toEqual({ offset: 20, top: 4 });
  });

  it("captures open spots, flushes to viewState, and reloads defensively", async () => {
    const setSpy = vi.spyOn(api, "setViewState").mockResolvedValue(undefined);
    const p = fakePane("main", "Note/A.md", { offset: 420, top: 12 });
    panes.set("main", p.runtime);

    captureOpenSpots();
    expect(_spotForTest("Note/A.md")).toEqual({ offset: 420, top: 12 });

    await flushSpots();
    expect(setSpy).toHaveBeenCalledWith(RESUME_SPOTS_KEY, {
      v: 1,
      spots: [["Note/A.md", { offset: 420, top: 12 }]],
    });

    // Lettura difensiva: v !== 1 si scarta senza errori.
    vi.spyOn(api, "viewState").mockResolvedValue({ v: 2, spots: [["Note/A.md", { offset: 10, top: 0 }]] });
    await loadSpots();
    expect(_spotForTest("Note/A.md")).toBeUndefined();
  });

  it("resumes on arriveSpots when mode is spot, notifies listeners, and respects explicitPage & dropPendingResume", () => {
    const p = fakePane("main", "Note/B.md", { offset: 300, top: 8 });
    panes.set("main", p.runtime);
    captureOpenSpots();

    const notified = vi.fn();
    const stop = onResumed(notified);

    // Con explicitPage non riprende.
    expectArrival("main", "Note/B.md", 5);
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(p.follow).not.toHaveBeenCalled();

    // Con dropPendingResume non riprende.
    expectArrival("main", "Note/B.md", null);
    dropPendingResume("main");
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(p.follow).not.toHaveBeenCalled();

    // Senza explicitPage riprende e avvisa.
    expectArrival("main", "Note/B.md", null);
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(p.follow).toHaveBeenCalledWith({ offset: 300, top: 8 });
    expect(notified).toHaveBeenCalledWith({
      paneId: "main",
      doc: "Note/B.md",
      point: { offset: 300, top: 8 },
      pdfPage: null,
    });
    stop();
  });

  it("dice a che pagina è arrivata una superficie a pagine (il PDF), per «Ripreso a pagina N»", () => {
    const p = fakePane("main", "Libri/C.pdf", { offset: 6, top: 3000 });
    let page = 1;
    p.follow.mockImplementation((pt: SurfaceScrollPoint) => {
      page = pt.offset + 1;
    });
    (p.runtime.surface as unknown as { pages: { current(): number } }).pages = { current: () => page };
    panes.set("main", p.runtime);
    captureOpenSpots();

    const notified = vi.fn();
    const stop = onResumed(notified);
    expectArrival("main", "Libri/C.pdf", null);
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(notified).toHaveBeenCalledWith(expect.objectContaining({ doc: "Libri/C.pdf", pdfPage: 7 }));
    stop();
  });

  it("enforces LRU ceiling of 400 spots", () => {
    for (let i = 0; i < RESUME_MAX_SPOTS + 5; i++) {
      const p = fakePane("main", `Note/${i}.md`, { offset: i + 1, top: 0 });
      panes.set("main", p.runtime);
      captureOpenSpots();
    }
    expect(_spotForTest("Note/0.md")).toBeUndefined();
    expect(_spotForTest(`Note/${RESUME_MAX_SPOTS + 4}.md`)).toEqual({
      offset: RESUME_MAX_SPOTS + 5,
      top: 0,
    });
  });
});
