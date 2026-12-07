// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { SPRING_HOLD_MS, createCustomizeController } from "./customize";
import { createFloatingBarStoreHub } from "./store";
import type { FloatingBarAdapter, FloatingBarItem, FloatingBarTabConfig } from "./types";

function makeTabs(): FloatingBarTabConfig[] {
  return [
    {
      id: "home",
      name: "Principale",
      icon: "home",
      boxes: [
        { id: "b1", w: "fit", size: "auto", view: null, order: ["a"], extra: [] },
        { id: "b2", w: "fit", size: "auto", view: null, order: ["b"], extra: [] },
      ],
    },
    {
      id: "insert",
      name: "Inserisci",
      icon: "plus",
      boxes: [{ id: "b3", w: "fit", size: "auto", view: null, order: ["c"], extra: [] }],
    },
  ];
}

function makeAdapter(host: HTMLElement): FloatingBarAdapter {
  const items: FloatingBarItem[] = ["a", "b", "c"].map((id) => ({
    id,
    group: "tool",
    label: `Cmd ${id}`,
    icon: "<svg></svg>",
    run: vi.fn(),
  }));
  return {
    key: "svg-full",
    favKey: "svg",
    el: host,
    bar: host,
    ribAfter: host,
    dock: null,
    stage: host,
    defaults: ["a", "b"],
    custTabs: [],
    active: () => true,
    modules: () => [],
    defaultTabs: () => makeTabs(),
    resolve: (id) => items.find((i) => i.id === id) ?? null,
    catalog: () => items,
  };
}

describe("kit/floating-bar/customize (T10)", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("blocca tutti i percorsi drag fuori modifica e supporta Ripristina -> Annulla", () => {
    const life = openLifetime();
    const host = document.createElement("div");
    document.body.append(host);
    const map = new Map<string, unknown>();
    const hub = createFloatingBarStoreHub({
      read: <T>(k: string) => Promise.resolve((map.get(k) as T | undefined) ?? null),
      write: (k, v) => {
        map.set(k, v);
        return Promise.resolve();
      },
    });
    const adapter = makeAdapter(host);
    const store = hub.getStore("svg-full", "svg", ["a", "b"], () => adapter.defaultTabs());
    const onSync = vi.fn();

    const cust = createCustomizeController({
      hostEl: host,
      adapter,
      store,
      hub,
      onSync,
      onOpenLibrary: vi.fn(),
      onOpenTab: vi.fn(),
      lifetime: life,
    });

    // Fuori modifica ogni drag è bloccato (nessun ghost, nessuna mutazione)
    const down = new MouseEvent("pointerdown", { clientX: 10, clientY: 10, bubbles: true }) as unknown as PointerEvent;
    cust.startBoxDrag("b1", down);
    cust.startExternalItemDrag("c", down);
    cust.startTabDrag("home", down);
    expect(host.querySelector(".svb-drag-ghost")).toBeNull();
    expect(host.dataset.svbDragging).toBeUndefined();

    // Attiva modifica, modifica lo stato, fa Ripristina e poi Annulla -> recupera la barra personalizzata
    cust.setCustomizing(true);
    expect(host.dataset.fbCustomizing).toBe("true");
    store.tabs[0]!.name = "Mia barra";
    store.items = ["c"];
    cust.bannerEl.querySelector<HTMLButtonElement>("[data-fb7-reset]")?.click();
    expect(store.tabs[0]!.name).toBe("Principale");
    expect(store.items).toEqual(["a", "b"]);
    expect(cust.undoCount()).toBe(1);

    cust.popUndo();
    expect(store.tabs[0]!.name).toBe("Mia barra");
    expect(store.items).toEqual(["c"]);
    expect(cust.undoCount()).toBe(0);

    life.close();
  });

  it("gestisce spring-hold a 380 ms, vassoi di rilascio, Escape a metà drag, modale .svb-cust e azioni presa", () => {
    vi.useFakeTimers();
    const life = openLifetime();
    const host = document.createElement("div");
    const closedTabHead = document.createElement("button");
    closedTabHead.className = "svb-head";
    closedTabHead.dataset.tabId = "insert";
    host.append(closedTabHead);
    document.body.append(host);

    const hub = createFloatingBarStoreHub({
      read: () => Promise.resolve(null),
      write: () => Promise.resolve(),
    });
    const adapter = makeAdapter(host);
    const store = hub.getStore("svg-full", "svg", ["a", "b"], () => adapter.defaultTabs());
    store.favOn = false;

    const onOpenTab = vi.fn();
    const onOpenLibrary = vi.fn();
    const cust = createCustomizeController({
      hostEl: host,
      adapter,
      store,
      hub,
      onSync: vi.fn(),
      onOpenLibrary,
      onOpenTab,
      lifetime: life,
    });
    cust.setCustomizing(true);

    // Simula elementFromPoint sul tab chiuso -> spring-hold 380 ms
    const origEfp = document.elementFromPoint;
    document.elementFromPoint = vi.fn(() => closedTabHead);
    const down = new MouseEvent("pointerdown", { clientX: 10, clientY: 10, bubbles: true }) as unknown as PointerEvent;
    cust.startExternalItemDrag("c", down);
    expect(host.querySelector(".svb-fav-tray")).not.toBeNull();
    expect(host.querySelector(".svb-more-tray")).not.toBeNull();

    document.dispatchEvent(new MouseEvent("pointermove", { clientX: 50, clientY: 10 }));
    expect(closedTabHead.classList.contains("spring-hold")).toBe(true);
    vi.advanceTimersByTime(SPRING_HOLD_MS);
    expect(onOpenTab).toHaveBeenCalledWith("insert");

    // Escape a metà drag rimuove vassoi e fantasma senza mutare lo store
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(host.querySelector(".svb-drag-ghost")).toBeNull();
    expect(host.querySelector(".svb-fav-tray")).toBeNull();
    document.elementFromPoint = origEfp;

    // Modale .svb-cust + protezione ultima scheda
    cust.openModal(closedTabHead, "tabs");
    expect(document.querySelector(".svb-cust")).not.toBeNull();
    document.querySelector<HTMLButtonElement>('[data-cust-del-tab="insert"]')?.click();
    expect(store.tabs).toHaveLength(1);
    expect(document.querySelector<HTMLButtonElement>('[data-cust-del-tab="home"]')?.disabled).toBe(true);
    document.querySelector(".svb-cust-back")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".svb-cust")).toBeNull();

    // Azioni presa
    expect(cust.getGripExtraItems()).toHaveLength(4);
    cust.handleGripAction("lbl", closedTabHead);
    expect(store.favLabels).toBe(true);
    cust.handleGripAction("cust", closedTabHead);
    expect(onOpenLibrary).toHaveBeenCalledWith(true);

    life.close();
  });
});
