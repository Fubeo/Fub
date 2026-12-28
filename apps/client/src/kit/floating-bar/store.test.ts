import { describe, expect, it, vi } from "vitest";
import {
  BAR_STATE_PREFIX,
  FAV_STATE_PREFIX,
  MAX_FAV_ITEMS,
  MAX_UNDO,
  addFavoriteItem,
  applyUndoSnapshot,
  captureUndoSnapshot,
  cloneTabs,
  createFloatingBarStoreHub,
  createUndoStack,
  removeFavoriteItem,
  removeTabFromStore,
  sanitizeSavedBar,
  sanitizeSavedFav,
  type StoreListener,
} from "./store";
import { FB_DATA_ATTRS, type FloatingBarStoragePort, type FloatingBarTabConfig } from "./types";

function makeTabs(prefix = "t"): FloatingBarTabConfig[] {
  return [
    {
      id: `${prefix}-home`,
      name: "Principale",
      icon: "home",
      boxes: [{ id: "tools", w: "fit", size: "auto", view: null, order: null, extra: [] }],
    },
    {
      id: `${prefix}-insert`,
      name: "Inserisci",
      icon: "plus",
      boxes: [{ id: "shapes", w: 220, size: "open", view: "tiles", order: ["rect", "oval"], extra: ["star"] }],
    },
  ];
}

function makeMemoryStorage(initial: Record<string, unknown> = {}): {
  port: FloatingBarStoragePort;
  map: Map<string, unknown>;
} {
  const map = new Map<string, unknown>(Object.entries(initial));
  return {
    map,
    port: {
      read: <T>(key: string) => Promise.resolve((map.get(key) as T | undefined) ?? null),
      write: (key: string, value: unknown) => {
        map.set(key, value);
        return Promise.resolve();
      },
    },
  };
}

describe("kit/floating-bar/store (T1)", () => {
  it("esporta FB_DATA_ATTRS congelato con tutti gli attributi chiave", () => {
    expect(Object.isFrozen(FB_DATA_ATTRS)).toBe(true);
    expect(FB_DATA_ATTRS).toContain("data-v61");
    expect(FB_DATA_ATTRS).toContain("data-fb-lib");
    expect(FB_DATA_ATTRS).toContain("data-fb-customizing");
    expect(FB_DATA_ATTRS).toContain("data-fb7-swatch");
  });

  it("cloneTabs normalizza e clona in profondità senza alias", () => {
    const src = makeTabs();
    const copy = cloneTabs(src);
    expect(copy).toEqual(src);
    copy[1]!.boxes[0]!.order!.push("line");
    expect(src[1]!.boxes[0]!.order).toEqual(["rect", "oval"]);
  });

  it("sanitizeSavedBar e sanitizeSavedFav gestiscono JSON corrotto, versioni ignote e cap 32", () => {
    const defTabs = makeTabs();
    expect(sanitizeSavedBar("{corrotto", defTabs).tabs).toEqual(defTabs);
    expect(sanitizeSavedBar({ v: 99, tabs: [] }, defTabs).tabs).toEqual(defTabs);
    expect(sanitizeSavedBar({ v: 1, pinned: false, tabs: [] }, defTabs).tabs).toEqual(defTabs);

    const many = Array.from({ length: 45 }, (_, i) => `cmd-${i}`);
    const cleanFav = sanitizeSavedFav({ v: 1, favOn: false, favLabels: true, items: [...many, "cmd-0"] }, ["a"]);
    expect(cleanFav.favOn).toBe(false);
    expect(cleanFav.favLabels).toBe(true);
    expect(cleanFav.items).toHaveLength(MAX_FAV_ITEMS);
    expect(cleanFav.items[0]).toBe("cmd-0");
  });

  it("sincronizza i preferiti su favKey condiviso (svg-full <-> svg-simple) mantenendo le schede separate", async () => {
    const { port } = makeMemoryStorage();
    const hub = createFloatingBarStoreHub(port);
    const full = hub.getStore("svg-full", "svg", ["select", "pen"], () => makeTabs("full"));
    const simple = hub.getStore("svg-simple", "svg", ["select", "pen"], () => makeTabs("simple"));

    expect(addFavoriteItem(full, "rect")).toEqual({ ok: true });
    full.favLabels = true;
    full.tabs[0]!.name = "Disegno pieno";
    await hub.saveStore(full);

    expect(simple.items).toEqual(["select", "pen", "rect"]);
    expect(simple.favLabels).toBe(true);
    expect(simple.tabs[0]!.name).toBe("Principale");
  });

  it("blocca il 33° preferito e il tentativo di rimuovere l'ultima scheda", () => {
    const { port } = makeMemoryStorage();
    const hub = createFloatingBarStoreHub(port);
    const defaults = Array.from({ length: MAX_FAV_ITEMS }, (_, i) => `item-${i}`);
    const st = hub.getStore("pdf", "pdf", defaults, () => [makeTabs()[0]!]);

    expect(addFavoriteItem(st, "item-32")).toEqual({ ok: false, reason: "limit" });
    expect(addFavoriteItem(st, "item-0")).toEqual({ ok: false, reason: "duplicate" });
    expect(removeFavoriteItem(st, "inesistente")).toEqual({ ok: false, reason: "missing" });
    expect(removeFavoriteItem(st, "item-0")).toEqual({ ok: true });
    expect(removeTabFromStore(st, "t-home")).toEqual({ ok: false, reason: "last-tab" });
  });

  it("evita regressioni in caso di idratazione asincrona in ritardo (revisione più alta vince)", async () => {
    const deferred: { resolve?: (v: unknown) => void } = {};
    const port: FloatingBarStoragePort = {
      read: <T>(key: string) => {
        if (key === `${BAR_STATE_PREFIX}docx`) {
          return new Promise<T | null>((resolve) => {
            deferred.resolve = (v) => resolve(v as T | null);
          });
        }
        return Promise.resolve(null);
      },
      write: () => Promise.resolve(),
    };
    const hub = createFloatingBarStoreHub(port);
    const st = hub.getStore("docx", "docx", ["bold"], () => makeTabs("doc"));

    st.pinned = false;
    await hub.saveStore(st);

    deferred.resolve?.({ v: 1, pinned: true, tabs: makeTabs("vecchio") });
    await Promise.resolve();
    await Promise.resolve();

    expect(st.pinned).toBe(false);
    expect(st.tabs[0]!.id).toBe("doc-home");
  });

  it("propaga globalmente setDockSide e persiste lo stato", async () => {
    const { port, map } = makeMemoryStorage();
    const hub = createFloatingBarStoreHub(port);
    const listener = vi.fn();
    const off = hub.subscribe(listener);

    expect(hub.getDockSide()).toBe("basso");
    await hub.setDockSide("sinistra");
    expect(hub.getDockSide()).toBe("sinistra");
    expect(listener).toHaveBeenCalledWith({ kind: "dock-side", side: "sinistra" });

    off();
    await hub.setDockSide("destra");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(map.size).toBeGreaterThan(0);
  });

  it("gestisce lo stack di annullamento con limite FIFO a 30 passi", () => {
    const { port } = makeMemoryStorage();
    const hub = createFloatingBarStoreHub(port);
    const st = hub.getStore("xlsx", "xlsx", ["sum"], () => makeTabs("xl"));
    const undo = createUndoStack(MAX_UNDO);

    expect(undo.pop()).toBeNull();
    for (let i = 1; i <= 35; i++) {
      st.seq = i;
      undo.push(captureUndoSnapshot(st));
    }
    expect(undo.size()).toBe(MAX_UNDO);
    const latest = undo.pop()!;
    expect(latest.seq).toBe(35);
    applyUndoSnapshot(st, latest);
    expect(st.seq).toBe(35);

    let oldest = latest;
    while (undo.size() > 0) oldest = undo.pop()!;
    expect(oldest.seq).toBe(6);
  });

  it("idrata separatamente barra e preferiti dallo storage", async () => {
    const { port } = makeMemoryStorage({
      [`${BAR_STATE_PREFIX}canvas`]: { v: 1, pinned: false, ribLabels: false, lastTab: "c-insert", seq: 4, tabs: makeTabs("c") },
      [`${FAV_STATE_PREFIX}canvas`]: { v: 1, favOn: false, favLabels: true, items: ["card", "arrow"] },
    });
    const hub = createFloatingBarStoreHub(port);
    const st = hub.getStore("canvas", "canvas", ["card"], () => makeTabs("def"));
    await hub.hydrate("canvas");

    expect(st.pinned).toBe(false);
    expect(st.ribLabels).toBe(false);
    expect(st.openTab).toBeNull();
    expect(st.lastTab).toBe("c-insert");
    expect(st.favOn).toBe(false);
    expect(st.favLabels).toBe(true);
    expect(st.items).toEqual(["card", "arrow"]);
  });

  it("emette l'evento fav al caricamento dei preferiti salvati e tace se lo store cambia durante la lettura", async () => {
    const { port } = makeMemoryStorage({
      [`${FAV_STATE_PREFIX}canvas`]: { v: 1, favOn: true, favLabels: false, items: ["card", "arrow"] },
    });
    const hub = createFloatingBarStoreHub(port);
    const events: Parameters<StoreListener>[0][] = [];
    hub.subscribe((ev) => events.push(ev));

    hub.getStore("canvas", "canvas", ["card"], () => makeTabs("def"));
    await new Promise((r) => setTimeout(r, 0));

    expect(events).toEqual([
      { kind: "bar", key: "canvas", favKey: "canvas" },
      { kind: "fav", key: "canvas", favKey: "canvas" },
    ]);

    const deferredBar: { resolve?: (v: unknown) => void } = {};
    const latePort: FloatingBarStoragePort = {
      read: <T>(key: string) => {
        if (key === `${BAR_STATE_PREFIX}docx`) {
          return new Promise<T | null>((resolve) => {
            deferredBar.resolve = (v) => resolve(v as T | null);
          });
        }
        if (key === `${FAV_STATE_PREFIX}docx`) {
          return Promise.resolve({ v: 1, favOn: true, favLabels: false, items: ["italic"] } as T);
        }
        return Promise.resolve(null);
      },
      write: () => Promise.resolve(),
    };
    const lateHub = createFloatingBarStoreHub(latePort);
    const st = lateHub.getStore("docx", "docx", ["bold"], () => makeTabs("doc"));
    st.pinned = false;
    await lateHub.saveStore(st);

    const lateListener = vi.fn();
    lateHub.subscribe(lateListener);
    deferredBar.resolve?.({ v: 1, pinned: true, tabs: makeTabs("vecchio") });
    await new Promise((r) => setTimeout(r, 0));

    expect(lateListener).not.toHaveBeenCalled();
  });
});
