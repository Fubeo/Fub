// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../ui/views", () => ({ unmountViewFromPane: vi.fn() }));
import type { SurfaceScrollLink, SurfaceScrollPoint } from "../editors/core/registry";
import {
  linkScrolls,
  paneCanShowLinkButton,
  resetScrollLinkStateForTests,
  scrollMates,
  setPanesLinkModeForTests,
  toggleScrollLink,
} from "./document-controller-commands";
import { panes } from "./document-controller-state";
import { defaultLayout, layout, openIn, setLayout, setPaneLink, split } from "./layout";

function fakeSurface(initial: SurfaceScrollPoint = { offset: 10, top: 0 }) {
  let pt = initial;
  const listeners = new Set<() => void>();
  const followed: SurfaceScrollPoint[] = [];
  const scrollLink: SurfaceScrollLink = {
    point: () => pt,
    follow: (next) => {
      pt = next;
      followed.push(next);
    },
    onScroll: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return {
    surface: { scrollLink } as never,
    followed,
    emitScroll: () => {
      for (const fn of listeners) fn();
    },
  };
}

describe("scroll-link (T14)", () => {
  afterEach(() => {
    resetScrollLinkStateForTests();
    panes.clear();
    setLayout(defaultLayout());
    vi.restoreAllMocks();
  });

  it("in auto mode links two unlinked panes on the same doc, and clicking chain separates them until count < 2", () => {
    setLayout(defaultLayout());
    const p1 = layout.focus;
    openIn(p1, "a.md");
    const p2 = split(p1, "row")!;
    openIn(p2, "a.md");

    const s1 = fakeSurface({ offset: 42, top: -10 });
    const s2 = fakeSurface({ offset: 0, top: 0 });
    panes.set(p1, { id: p1, shown: { k: "doc", doc: "a.md" }, surface: s1.surface } as never);
    panes.set(p2, { id: p2, shown: { k: "doc", doc: "a.md" }, surface: s2.surface } as never);

    setPanesLinkModeForTests("auto");
    linkScrolls();

    expect(paneCanShowLinkButton(p1)).toBe(true);
    expect(scrollMates(p1)).toEqual([p2]);
    expect(scrollMates(p2)).toEqual([p1]);

    s1.emitScroll();
    expect(s2.followed).toEqual([{ offset: 42, top: -10 }]);

    // Clic sulla catena in modalità auto separa i due riquadri (LK_OFF).
    toggleScrollLink(p1);
    expect(scrollMates(p1)).toEqual([]);
    expect(scrollMates(p2)).toEqual([]);

    // Un nuovo linkScrolls rispetta LK_OFF finché ci sono 2 riquadri sul file.
    linkScrolls();
    expect(scrollMates(p1)).toEqual([]);

    // Chiudendo uno dei due e riaprendolo, LK_OFF si pulisce e tornano legati.
    panes.set(p2, { id: p2, shown: { k: "doc", doc: "b.md" }, surface: s2.surface } as never);
    linkScrolls();
    panes.set(p2, { id: p2, shown: { k: "doc", doc: "a.md" }, surface: s2.surface } as never);
    linkScrolls();
    expect(scrollMates(p1)).toEqual([p2]);
  });

  it("in chain mode stays unlinked until toggleScrollLink links all panes of the doc and aligns scroll", () => {
    setLayout(defaultLayout());
    const p1 = layout.focus;
    openIn(p1, "a.md");
    const p2 = split(p1, "row")!;
    openIn(p2, "a.md");

    const s1 = fakeSurface({ offset: 99, top: -5 });
    const s2 = fakeSurface({ offset: 0, top: 0 });
    panes.set(p1, { id: p1, shown: { k: "doc", doc: "a.md" }, surface: s1.surface } as never);
    panes.set(p2, { id: p2, shown: { k: "doc", doc: "a.md" }, surface: s2.surface } as never);

    setPanesLinkModeForTests("chain");
    linkScrolls();
    expect(paneCanShowLinkButton(p1)).toBe(true);
    expect(scrollMates(p1)).toEqual([]);

    toggleScrollLink(p1);
    expect(scrollMates(p1)).toEqual([p2]);
    expect(s2.followed).toEqual([{ offset: 99, top: -5 }]);

    // Un riquadro già collegato manualmente resta visibile anche su file diversi.
    setPaneLink(p1, "custom");
    setPaneLink(p2, null);
    panes.set(p2, { id: p2, shown: { k: "doc", doc: "b.md" }, surface: s2.surface } as never);
    linkScrolls();
    expect(paneCanShowLinkButton(p1)).toBe(true);
    expect(paneCanShowLinkButton(p2)).toBe(false);
  });
});
