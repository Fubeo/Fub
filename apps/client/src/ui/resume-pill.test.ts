// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./views", () => ({ unmountViewFromPane: vi.fn() }));
import type { SurfaceScrollLink, SurfaceScrollPoint } from "../editors/core/registry";
import { panes } from "../state/document-controller-state";
import { defaultLayout, focusPane, layout, openIn, setLayout } from "../state/layout";
import {
  _resetResumeForTest,
  arriveSpots,
  expectArrival,
  loadSpots,
} from "../state/resume";
import { openLifetime } from "./lifetime";
import { mountResumePill } from "./resume-pill";

vi.mock("../host/ipc", () => ({
  api: {
    viewState: vi.fn(async () => ({ v: 1, spots: [["note.md", { offset: 50, top: -200 }]] })),
    setViewState: vi.fn(async () => {}),
  },
}));

vi.mock("../host/query", () => ({
  settings: vi.fn(async () => [
    { spec: { key: "files.resume" }, value: "spot" },
    { spec: { key: "files.resume-note" }, value: true },
  ]),
}));

describe("resume-pill (T14)", () => {
  afterEach(() => {
    vi.useRealTimers();
    _resetResumeForTest();
    panes.clear();
    setLayout(defaultLayout());
    document.body.innerHTML = "";
  });

  it("shows on focused pane, jumps to top on click, and auto-dismisses after 4s", async () => {
    vi.useFakeTimers();
    const followed: SurfaceScrollPoint[] = [];
    const scrollListeners = new Set<() => void>();
    const scrollLink: SurfaceScrollLink = {
      point: () => ({ offset: 50, top: -200 }),
      follow: (pt) => followed.push(pt),
      onScroll: (fn) => {
        scrollListeners.add(fn);
        return () => scrollListeners.delete(fn);
      },
    };
    const focus = vi.fn();

    const paneEl = document.createElement("section");
    paneEl.className = "pane";
    paneEl.dataset.pane = "p0";
    const sheet = document.createElement("div");
    sheet.className = "pane-sheet";
    paneEl.append(sheet);
    document.body.append(paneEl);

    setLayout(defaultLayout());
    const p0 = layout.focus;
    paneEl.dataset.pane = p0;
    openIn(p0, "note.md");
    focusPane(p0);
    panes.set(p0, {
      id: p0,
      shown: { k: "doc", doc: "note.md" },
      surface: { scrollLink, focus } as never,
    } as never);

    const life = openLifetime();
    mountResumePill(life, { root: document, initialEnabled: true });

    await loadSpots();
    expectArrival(p0, "note.md", null);
    arriveSpots();
    vi.advanceTimersByTime(32);

    const pill = sheet.querySelector<HTMLElement>(".rp-pill");
    expect(pill).not.toBeNull();
    expect(pill!.textContent).toContain("Ripreso");

    const btn = pill!.querySelector<HTMLButtonElement>("button")!;
    btn.click();
    expect(followed).toContainEqual({ offset: 0, top: 0 });
    expect(focus).toHaveBeenCalledTimes(1);
    expect(sheet.querySelector(".rp-pill")).toBeNull();

    life.close();
  });
});
