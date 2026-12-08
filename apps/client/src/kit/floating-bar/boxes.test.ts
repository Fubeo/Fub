// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { deckTopItems, renderBoxElement, resolveBoxData, startBoxResize, type BoxRenderCallbacks } from "./boxes";
import type { FloatingBarAdapter, FloatingBarItem, FloatingBarModule } from "./types";

function makeItem(id: string, overrides: Partial<FloatingBarItem> = {}): FloatingBarItem {
  return {
    id,
    group: "tool",
    label: `Strumento ${id}`,
    icon: "<svg viewBox='0 0 16 16'></svg>",
    run: vi.fn(),
    ...overrides,
  };
}

function makeAdapter(items: readonly FloatingBarItem[], mod: FloatingBarModule): FloatingBarAdapter {
  const map = new Map(items.map((it) => [it.id, it]));
  const el = document.createElement("div");
  return {
    key: "svg-full",
    el,
    bar: el,
    ribAfter: el,
    dock: null,
    stage: el,
    defaults: [],
    custTabs: [],
    active: () => true,
    modules: () => [mod],
    defaultTabs: () => [],
    resolve: (id) => map.get(id) ?? null,
    catalog: () => items,
  };
}

function makeCallbacks(overrides: Partial<BoxRenderCallbacks> = {}): BoxRenderCallbacks {
  return {
    onRunItem: vi.fn(),
    onOpenFolderPop: vi.fn(),
    onCycleSize: vi.fn(),
    onCycleView: vi.fn(),
    onRemoveBox: vi.fn(),
    onBoxWidthChange: vi.fn(),
    ...overrides,
  };
}

describe("kit/floating-bar/boxes (T6)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("deckTopItems promuove lo strumento attivo o l'ultimo usato senza duplicati e non produce mai +0", () => {
    const items2 = [makeItem("a"), makeItem("b")];
    expect(deckTopItems(items2, undefined)).toEqual({ top: items2, rest: [] });

    const items3 = [makeItem("a"), makeItem("b"), makeItem("c")];
    expect(deckTopItems(items3, undefined)).toEqual({ top: items3, rest: [] });

    const items5 = [makeItem("a"), makeItem("b"), makeItem("c"), makeItem("d", { on: true }), makeItem("e")];
    const promotedActive = deckTopItems(items5, "e");
    expect(promotedActive.top.map((i) => i.id)).toEqual(["a", "b", "d"]);
    expect(promotedActive.rest.map((i) => i.id)).toEqual(["c", "e"]);

    const items5Idle = [makeItem("a"), makeItem("b"), makeItem("c"), makeItem("d"), makeItem("e")];
    const promotedRecent = deckTopItems(items5Idle, "e");
    expect(promotedRecent.top.map((i) => i.id)).toEqual(["a", "b", "e"]);
    expect(promotedRecent.rest.map((i) => i.id)).toEqual(["c", "d"]);
  });

  it("renderizza le 4 viste e nasconde il bottone +N del mazzo quando ci sono <= 3 voci", () => {
    const life = openLifetime();
    const items = Array.from({ length: 6 }, (_, i) => makeItem(`t${i}`));
    const mod: FloatingBarModule = {
      id: "draw",
      title: "Disegno",
      icon: "pen",
      defaultView: "tiles",
      defaultItems: items.map((i) => i.id),
    };
    const adapter = makeAdapter(items, mod);
    const modsMap = new Map([[mod.id, mod]]);
    const cbs = makeCallbacks();

    // Vista tiles
    const dTiles = resolveBoxData({ id: "draw", w: "fit", size: "auto", view: "tiles", order: null, extra: [] }, modsMap, adapter)!;
    const elTiles = renderBoxElement(dTiles, { ribLabels: true, customizing: false, isFirst: true }, cbs, life);
    // Markup del simulatore: `.v64-open` > intestazione, corpo, cartella.
    expect(elTiles.querySelectorAll(".fbx-body > .svb-tile")).toHaveLength(6);
    expect(elTiles.querySelector(".v64-open > header.fbx-h > .fbx-grip")).not.toBeNull();
    expect(elTiles.querySelector(".fbx-h .fbx-t .fbx-tl")?.textContent).toBe("Disegno");
    expect(elTiles.querySelector(".fbx-h .fbx-menu")?.getAttribute("aria-haspopup")).toBe("menu");
    expect(elTiles.querySelector<HTMLElement>(".fbx-h .fbx-more")?.hidden).toBe(true);
    expect(elTiles.dataset.folded).toBe("false");

    // Vista righe
    const dRows = resolveBoxData({ id: "draw", w: "fit", size: "auto", view: "rows", order: null, extra: [] }, modsMap, adapter)!;
    const elRows = renderBoxElement(dRows, { ribLabels: true, customizing: false, isFirst: false }, cbs, life);
    expect(elRows.querySelectorAll(".fbx-body > .svb-row")).toHaveLength(6);

    // Vista folder con 6 voci -> 3 nel deck + "+3"
    const dFolder = resolveBoxData({ id: "draw", w: "fit", size: "fold", view: "tiles", order: null, extra: [] }, modsMap, adapter)!;
    const elFolder = renderBoxElement(dFolder, { ribLabels: true, customizing: true, isFirst: false }, cbs, life);
    expect(elFolder.dataset.folded).toBe("true");
    expect(elFolder.querySelectorAll(".v64-deck-ic")).toHaveLength(3);
    expect(elFolder.querySelector(".v64-deck-more .v64-deck-c1")?.textContent).toBe("+3");
    // Le scritte del prototipo (`fub-barre.js:2342`): cosa fa la pila, non «Apri riquadro».
    const pila = elFolder.querySelector<HTMLElement>(".v64-deck-more")!;
    expect(pila.getAttribute("aria-label")).toBe("Apri tutti gli strumenti di Disegno (+3)");
    expect(pila.dataset.tip).toBe("Disegno · altri 3|clic per aprire");
    // La puntina copia la voce nei preferiti (`fub-barre.js:2261`).
    const elPin = renderBoxElement(dTiles, { ribLabels: true, customizing: false, isFirst: false }, { ...cbs, onTogglePin: () => {} }, life);
    expect(elPin.querySelector("[data-svb-pin]")?.getAttribute("aria-label")).toBe("Copia nei preferiti");

    // Vista folder con 3 voci -> nessun .v64-deck-more (mai +0)
    const dSmall = resolveBoxData({ id: "draw", w: "fit", size: "fold", view: "tiles", order: ["t0", "t1", "t2"], extra: [] }, modsMap, adapter)!;
    const elSmall = renderBoxElement(dSmall, { ribLabels: true, customizing: false, isFirst: false }, cbs, life);
    expect(elSmall.querySelector(".v64-deck-more")).toBeNull();

    // Zero style="" inline HTML
    expect(elTiles.innerHTML).not.toContain("style=");
    expect(elFolder.innerHTML).not.toContain("style=");
    life.close();
  });

  it("startBoxResize fa snap a passi di colonna, mostra .fbx-guide e annulla su Escape", () => {
    const life = openLifetime();
    const host = document.createElement("div");
    const box = document.createElement("section");
    host.append(box);
    document.body.append(host);

    const onCommit = vi.fn();
    const down = new MouseEvent("pointerdown", { clientX: 100, bubbles: true }) as unknown as PointerEvent;
    startBoxResize(box, down, { minW: 96, maxW: 480, stepPx: 48, hostEl: host, onCommit }, life);

    expect(box.dataset.sizing).toBe("true");
    expect(host.querySelector(".fbx-guide")).not.toBeNull();

    document.dispatchEvent(new MouseEvent("pointermove", { clientX: 200 }));
    expect(box.style.getPropertyValue("--fbx-w")).toBe("192px");

    document.dispatchEvent(new MouseEvent("pointerup"));
    expect(onCommit).toHaveBeenCalledWith(192);
    expect(host.querySelector(".fbx-guide")).toBeNull();
    expect(box.dataset.sizing).toBeUndefined();

    // Annullamento con Escape
    const onCommit2 = vi.fn();
    startBoxResize(box, down, { minW: 96, maxW: 480, stepPx: 48, hostEl: host, onCommit: onCommit2 }, life);
    document.dispatchEvent(new MouseEvent("pointermove", { clientX: 260 }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onCommit2).not.toHaveBeenCalled();
    expect(host.querySelector(".fbx-guide")).toBeNull();
    life.close();
  });
});
