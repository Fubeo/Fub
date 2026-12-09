// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../../ui/views", () => ({ unmountViewFromPane: vi.fn() }));
import type { SurfaceScrollLink } from "../../../editors/core/registry";
import {
  linkScrolls,
  resetScrollLinkStateForTests,
  scrollMates,
  setPanesLinkModeForTests,
} from "../../../state/document-controller-commands";
import { panes } from "../../../state/document-controller-state";
import { defaultLayout, layout, openIn, setLayout, split } from "../../../state/layout";
import { emit } from "../../../state/store";
import { openLifetime } from "../../../ui/lifetime";
import { mountLinkButton } from "./link-button";

function fakeSurface() {
  const scrollLink: SurfaceScrollLink = {
    point: () => ({ offset: 12, top: 0 }),
    follow: () => {},
    onScroll: () => () => {},
  };
  return { scrollLink } as never;
}

describe("link-button (T14)", () => {
  afterEach(() => {
    resetScrollLinkStateForTests();
    panes.clear();
    setLayout(defaultLayout());
    document.body.innerHTML = "";
  });

  it("mounts .lk-btn inside .ph-r and toggles scroll-link on click", () => {
    const panesEl = document.createElement("div");
    panesEl.id = "panes";
    panesEl.innerHTML = `
      <section class="pane" data-pane="p0"><div class="ph-r"></div></section>
      <section class="pane" data-pane="p1"><div class="ph-r"></div></section>
    `;
    document.body.append(panesEl);

    setLayout(defaultLayout());
    const p0 = layout.focus;
    openIn(p0, "doc.md");
    const p1 = split(p0, "row")!;
    openIn(p1, "doc.md");
    panesEl.querySelectorAll<HTMLElement>(".pane")[0]!.dataset.pane = p0;
    panesEl.querySelectorAll<HTMLElement>(".pane")[1]!.dataset.pane = p1;

    panes.set(p0, { id: p0, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);
    panes.set(p1, { id: p1, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);

    const life = openLifetime();
    mountLinkButton(life);

    setPanesLinkModeForTests("chain");
    linkScrolls();

    const btn = panesEl.querySelector<HTMLButtonElement>(`.pane[data-pane="${p0}"] .lk-btn`);
    expect(btn).not.toBeNull();
    expect(btn!.hidden).toBe(false);
    expect(btn!.getAttribute("aria-pressed")).toBe("false");

    btn!.click();
    expect(scrollMates(p0)).toEqual([p1]);
    expect(btn!.getAttribute("aria-pressed")).toBe("true");

    life.close();
    expect(panesEl.querySelector(".lk-btn")).toBeNull();
  });

  it("sta prima della figura della modalità e sparisce su una versione di prima", () => {
    const panesEl = document.createElement("div");
    panesEl.id = "panes";
    panesEl.innerHTML = `
      <section class="pane"><div class="ph-r"><button class="mode-btn"></button></div></section>
      <section class="pane"><div class="ph-r"></div></section>
    `;
    document.body.append(panesEl);
    setLayout(defaultLayout());
    const p0 = layout.focus;
    openIn(p0, "doc.md");
    const p1 = split(p0, "row")!;
    openIn(p1, "doc.md");
    const [el0, el1] = [...panesEl.querySelectorAll<HTMLElement>(".pane")];
    el0!.dataset.pane = p0;
    el1!.dataset.pane = p1;
    panes.set(p0, { id: p0, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);
    panes.set(p1, { id: p1, shown: { k: "doc", doc: "doc.md" }, surface: fakeSurface() } as never);

    const life = openLifetime();
    mountLinkButton(life);
    setPanesLinkModeForTests("chain");
    linkScrolls();

    const btn = el0!.querySelector<HTMLButtonElement>(".lk-btn")!;
    expect(btn.nextElementSibling?.classList.contains("mode-btn")).toBe(true);
    expect(btn.hidden).toBe(false);

    el0!.classList.add("is-version-preview");
    emit("version-preview");
    expect(btn.hidden).toBe(true);
    el0!.classList.remove("is-version-preview");
    emit("version-preview");
    expect(btn.hidden).toBe(false);

    life.close();
  });
});
