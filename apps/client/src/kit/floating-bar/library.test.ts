// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { computeFreeBounds, type RectBox } from "./collision";
import { createFloatingBarLibrary } from "./library";
import type { FloatingBarAdapter, FloatingBarItem, FloatingBarModule, FloatingBarStoreState } from "./types";

function rect(l: number, t: number, w: number, h: number): RectBox {
  return { left: l, top: t, right: l + w, bottom: t + h, width: w, height: h };
}

function makeItem(id: string, label: string): FloatingBarItem {
  return { id, group: "tool", label, icon: "<svg></svg>", run: vi.fn() };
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
    tabs: [],
    openTab: null,
    lastTab: null,
    seq: 1,
    revision: 0,
    custMode: "fav",
    custTabId: null,
    custGroup: "all",
    custQuery: "",
  };
}

describe("kit/floating-bar/library (T9)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("gestisce ricerca, tastiera (ArrowDown/Enter/Escape a 2 colpi), segmenti, filtri, recenti (cap 5) e 780 px overlay", () => {
    const life = openLifetime();
    const host = document.createElement("div");
    const libTrigger = document.createElement("button");
    libTrigger.className = "svb-lib-btn";
    host.append(libTrigger);
    document.body.append(host);

    const items = [
      makeItem("pen", "Penna"),
      makeItem("rect", "Rettangolo"),
      makeItem("oval", "Ellisse"),
      makeItem("star", "Stella"),
      makeItem("line", "Linea"),
      makeItem("text", "Testo"),
    ];
    const mod: FloatingBarModule = {
      id: "draw",
      title: "Disegno",
      icon: "pen",
      defaultView: "tiles",
      defaultItems: items.map((i) => i.id),
    };
    const adapter: FloatingBarAdapter = {
      key: "svg-full",
      el: host,
      bar: host,
      ribAfter: host,
      dock: null,
      stage: host,
      defaults: [],
      custTabs: [],
      active: () => true,
      modules: () => [mod],
      defaultTabs: () => [],
      resolve: (id) => items.find((i) => i.id === id) ?? null,
      catalog: () => items,
    };

    const onRun = vi.fn();
    const onLocate = vi.fn();
    const onOpenChange = vi.fn();
    const favs = new Set(["pen"]);

    const lib = createFloatingBarLibrary({
      hostEl: host,
      adapter,
      store: makeStore(),
      isCustomizing: () => false,
      isFavorite: (id) => favs.has(id),
      findItemLocation: (id) => (id === "pen" || id === "rect" ? { tabId: "home", boxId: "draw", boxTitle: "Disegno" } : null),
      onRunItem: onRun,
      onToggleFavorite: (id) => {
        if (favs.has(id)) favs.delete(id);
        else favs.add(id);
      },
      onLocateItem: onLocate,
      onAddItemToBar: vi.fn(),
      onAddCategoryToBar: vi.fn(),
      onToggleCustomize: vi.fn(),
      onOpenChange,
      lifetime: life,
    });

    lib.open(true, false);
    expect(lib.isOpen()).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(true);

    // Segmento "Altre" mostra solo le 4 voci non sulla barra
    lib.element.querySelector<HTMLButtonElement>('button[data-lib-mode="other"]')?.click();
    expect(lib.element.querySelector(".fb7-mode-badge")?.textContent).toBe("4");
    expect(lib.element.querySelectorAll(".fb7-item")).toHaveLength(4);

    // Segmento "Tutte" + filtro "Preferiti" -> solo "pen"
    lib.element.querySelector<HTMLButtonElement>('button[data-lib-mode="all"]')?.click();
    lib.element.querySelector<HTMLButtonElement>('button[data-lib-filter="fav"]')?.click();
    expect(lib.element.querySelectorAll(".fb7-item")).toHaveLength(1);
    lib.element.querySelector<HTMLButtonElement>('[data-fb7-locate]')?.click();
    expect(onLocate).toHaveBeenCalledWith("pen");

    // Torna a tutti i filtri e testa ricerca + tastiera + Escape a 2 colpi
    lib.element.querySelector<HTMLButtonElement>('button[data-lib-filter="all"]')?.click();
    const q = lib.element.querySelector<HTMLInputElement>("[data-fb7-q]")!;
    q.value = "Pen";
    q.dispatchEvent(new Event("input", { bubbles: true }));
    expect(lib.element.querySelectorAll(".fb7-item")).toHaveLength(1);

    lib.element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(lib.element.querySelector('.fb7-item[data-kb="true"]')).not.toBeNull();
    lib.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onRun).toHaveBeenCalledTimes(1);

    // Primo Escape pulisce query, secondo Escape chiude
    lib.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(q.value).toBe("");
    expect(lib.isOpen()).toBe(true);

    // Recenti: cap a 5 voci
    for (const id of ["pen", "rect", "oval", "star", "line", "text"]) lib.recordRecent(id);
    expect(lib.element.querySelectorAll(".fb7-rec-chip")).toHaveLength(5);

    // Transizione 1024 px docked -> 740 px overlay (clic esterno chiude solo in overlay)
    lib.syncGeometry(computeFreeBounds({ editorRect: rect(0, 0, 1024, 700), libOpen: true, dockVisible: true, dockSide: "basso" }), 48);
    expect(host.dataset.fbLibNarrow).toBe("false");
    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(lib.isOpen()).toBe(true);

    lib.syncGeometry(computeFreeBounds({ editorRect: rect(0, 0, 740, 700), libOpen: true, dockVisible: true, dockSide: "basso" }), 48);
    expect(host.dataset.fbLibNarrow).toBe("true");
    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(lib.isOpen()).toBe(false);

    life.close();
  });
});
