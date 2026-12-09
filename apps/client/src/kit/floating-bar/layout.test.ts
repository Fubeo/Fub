// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import type { ResolvedBoxData } from "./boxes";
import { computeFreeBounds, type RectBox } from "./collision";
import { createMorePopoverController, layoutRibbon } from "./layout";
import type { FloatingBarItem, FloatingBarStoreState } from "./types";

function rect(l: number, t: number, w: number, h: number): RectBox {
  return { left: l, top: t, right: l + w, bottom: t + h, width: w, height: h };
}

function makeItem(id: string): FloatingBarItem {
  return { id, group: "tool", label: `Cmd ${id}`, icon: "<svg></svg>", run: vi.fn() };
}

function makeBox(id: string, itemCount: number, size: "auto" | "open" | "fold" = "auto"): {
  el: HTMLElement;
  data: ResolvedBoxData;
} {
  const el = document.createElement("section");
  el.className = "fbx";
  el.dataset.fbxId = id;
  const body = document.createElement("div");
  body.className = "fbx-b";
  const items = Array.from({ length: itemCount }, (_, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = `${id}-${i}`;
    body.append(b);
    return makeItem(`${id}-${i}`);
  });
  el.append(body);
  const data: ResolvedBoxData = {
    config: { id, w: "fit", size, view: null, order: null, extra: [] },
    mod: { id, title: id, icon: "grid", defaultView: "tiles", defaultItems: items.map((i) => i.id) },
    view: "tiles",
    effView: size === "fold" ? "folder" : "tiles",
    items,
    extraItems: [],
  };
  return { el, data };
}

function makeStore(): FloatingBarStoreState {
  return {
    key: "svg-full",
    favKey: "svg",
    defaults: [],
    favOn: true,
    favLabels: false,
    ribLabels: true,
    pinned: true,
    items: [],
    tabs: [{ id: "home", name: "Home", icon: "home", boxes: [] }],
    openTab: "home",
    lastTab: "home",
    seq: 1,
    revision: 0,
    custMode: "fav",
    custTabId: null,
    custGroup: "all",
    custQuery: "",
  };
}

describe("kit/floating-bar/layout (T8)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("degrada progressivamente (density -> squeeze -> autoFold -> stack) e recupera simmetricamente quando torna spazio", () => {
    const life = openLifetime();
    const el = document.createElement("div");
    const ribEl = document.createElement("div");
    const moreBtn = document.createElement("button");
    const b1 = makeBox("first", 4, "auto");
    const b2 = makeBox("second", 5, "auto");
    const b3 = makeBox("third", 6, "auto");
    const boxes = [b1, b2, b3];
    const dataMap = new Map(boxes.map((b) => [b.el, b.data]));
    ribEl.append(b1.el, b2.el, b3.el, moreBtn);
    el.append(ribEl);
    document.body.append(el);

    // Simula scrollWidth sensibile a density, squeeze, autoFold e hidden
    Object.defineProperty(ribEl, "scrollWidth", {
      configurable: true,
      get() {
        const d = Number(ribEl.dataset.density || "0");
        let w = 0;
        for (const { el: bx } of boxes) {
          if (bx.hidden) continue;
          let bw = bx.dataset.folded === "true" ? 110 : bx.dataset.sq === "true" ? 170 : 220;
          bw -= d * 15;
          w += bw;
        }
        return w + (moreBtn.hidden ? 0 : 60);
      },
    });
    for (const { el: bx } of boxes) {
      Object.defineProperty(bx, "offsetWidth", { configurable: true, get: () => 200 });
    }

    // Spazio stretto (360 px) -> deve attivare degradazione e stack
    const narrowBounds = computeFreeBounds({
      editorRect: rect(0, 0, 380, 700),
      libOpen: false,
      dockVisible: true,
      dockSide: "basso",
    });
    const resNarrow = layoutRibbon({
      key: "svg-full",
      el,
      ribEl,
      moreBtnEl: moreBtn,
      store: makeStore(),
      activeTabId: "home",
      anchorEl: null,
      bounds: narrowBounds,
      libTop: 46,
      xlsxFxBottom: null,
      boxElements: boxes.map((b) => b.el),
      boxDataOf: (bx) => dataMap.get(bx) ?? null,
      animate: false,
      lifetime: life,
    });
    expect(resNarrow.density).toBe(2);
    expect(resNarrow.autoFoldedIds.length + resNarrow.overflowBoxIds.length).toBeGreaterThan(0);
    // Filetti solo fra riquadri visibili: il primo visibile senza, i nascosti senza segno.
    const visibili = boxes.filter((b) => !b.el.hidden).map((b) => b.el.dataset.v64Sep);
    expect(visibili[0]).toBe("false");
    expect(visibili.slice(1).every((v) => v === "true")).toBe(true);
    for (const b of boxes) if (b.el.hidden) expect(b.el.dataset.v64Sep).toBeUndefined();

    // Recupero simmetrico (1280 px) -> torna tutto a density 0, nessun autoFold, nessun overflow
    const wideBounds = computeFreeBounds({
      editorRect: rect(0, 0, 1280, 700),
      libOpen: false,
      dockVisible: true,
      dockSide: "basso",
    });
    const resWide = layoutRibbon({
      key: "svg-full",
      el,
      ribEl,
      moreBtnEl: moreBtn,
      store: makeStore(),
      activeTabId: "home",
      anchorEl: null,
      bounds: wideBounds,
      libTop: 46,
      xlsxFxBottom: null,
      boxElements: boxes.map((b) => b.el),
      boxDataOf: (bx) => dataMap.get(bx) ?? null,
      animate: false,
      lifetime: life,
    });
    expect(resWide.density).toBe(0);
    expect(resWide.autoFoldedIds).toEqual([]);
    expect(resWide.overflowBoxIds).toEqual([]);
    expect(moreBtn.hidden).toBe(true);
    expect(boxes.map((b) => b.el.dataset.v64Sep)).toEqual(["false", "true", "true"]);
    life.close();
  });

  it("stringendo, le righe diventano icone prima di piegarsi in cartella (come il simulatore)", () => {
    const life = openLifetime();
    const el = document.createElement("div");
    const ribEl = document.createElement("div");
    const moreBtn = document.createElement("button");
    const mk = (id: string, n: number): { el: HTMLElement; data: ResolvedBoxData } => {
      const b = makeBox(id, n);
      const body = document.createElement("div");
      body.className = "fbx-body";
      b.el.append(body);
      const data: ResolvedBoxData = { ...b.data, view: "rows", effView: "rows", mod: { ...b.data.mod, defaultView: "rows" } };
      return { el: b.el, data };
    };
    const boxes = [mk("first", 4), mk("path-pts", 5), mk("select-act", 6)];
    const dataMap = new Map(boxes.map((b) => [b.el, b.data]));
    ribEl.append(...boxes.map((b) => b.el), moreBtn);
    el.append(ribEl);
    document.body.append(el);
    // Righe 300 px, icone 120, cartella 90: a 700 px le righe non entrano, le icone sì.
    Object.defineProperty(ribEl, "scrollWidth", {
      configurable: true,
      get() {
        let w = 0;
        for (const { el: bx } of boxes) {
          if (bx.hidden) continue;
          w += bx.dataset.effView === "folder" ? 90 : bx.dataset.effView === "icons" ? 120 : 300;
        }
        return w;
      },
    });
    for (const { el: bx } of boxes) Object.defineProperty(bx, "offsetWidth", { configurable: true, get: () => 200 });
    const res = layoutRibbon({
      key: "svg-full",
      el,
      ribEl,
      moreBtnEl: moreBtn,
      store: makeStore(),
      activeTabId: "home",
      anchorEl: null,
      bounds: computeFreeBounds({ editorRect: rect(0, 0, 640, 700), libOpen: false, dockVisible: true, dockSide: "basso" }),
      libTop: 46,
      xlsxFxBottom: null,
      boxElements: boxes.map((b) => b.el),
      boxDataOf: (bx) => dataMap.get(bx) ?? null,
      animate: false,
      lifetime: life,
    });
    expect(res.autoFoldedIds).toEqual([]);
    expect(res.overflowBoxIds).toEqual([]);
    expect(boxes.map((b) => b.el.dataset.folded)).toEqual(["false", "false", "false"]);
    expect(boxes.slice(1).map((b) => b.el.dataset.effView)).toEqual(["icons", "icons"]);
    expect(boxes[1]!.el.querySelector<HTMLElement>(".fbx-body")!.dataset.effView).toBe("icons");
    life.close();
  });

  it("createMorePopoverController usa --v64-tcols via style.setProperty e si chiude su Escape", () => {
    const life = openLifetime();
    const host = document.createElement("div");
    const rib = document.createElement("div");
    const anchor = document.createElement("button");
    host.append(rib, anchor);
    document.body.append(host);

    const onRun = vi.fn();
    const editorRect = rect(0, 0, 1280, 760);
    const pop = createMorePopoverController({
      ribEl: rib,
      hostEl: host,
      getFreeBounds: () => computeFreeBounds({ editorRect, libOpen: false, dockVisible: true, dockSide: "basso" }),
      getEditorRect: () => editorRect,
      getDockState: () => ({ visible: true, side: "basso" }),
      onRunItem: onRun,
      lifetime: life,
    });

    pop.open(anchor, [{ title: "Forme", items: [makeItem("rect"), makeItem("oval"), makeItem("star")] }], "more");
    expect(pop.isOpen()).toBe(true);
    expect(pop.kind()).toBe("more");
    const grid = host.querySelector<HTMLElement>(".svb-more-grid")!;
    expect(grid.style.getPropertyValue("--v64-tcols")).toBe("3");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(pop.isOpen()).toBe(false);
    life.close();
  });
});
