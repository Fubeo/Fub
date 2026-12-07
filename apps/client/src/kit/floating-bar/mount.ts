// Assemblatore completo `mountFloatingBar` (`PLAN.md` T13): cuce in un unico
// componente montabile store, molle, collisioni, riquadri `.fbx`, dock `.pdk` +
// `.fb7-fav-style`, impaginazione 6 stadi, Libreria bianca e personalizzazione protetta.
// Porting fedele di `PLAN-ui/src/fub-barre.js` righe 188-375 e 2221-2521.
import { onLanguage as defaultOnLanguage, t } from "../../i18n/strings";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import {
  renderBoxElement,
  resolveBoxData,
  type ResolvedBoxData,
} from "./boxes";
import {
  computeFreeBounds,
  computeLibraryTop,
  type FreeStageBounds,
  type RectBox,
} from "./collision";
import { createCustomizeController } from "./customize";
import { createDockStyleSwatch } from "./dock-swatch";
import { createFavoritesDock } from "./favorites";
import { createMorePopoverController, layoutRibbon } from "./layout";
import { createFloatingBarLibrary } from "./library";
import {
  exitInterruptible,
  flyChipToSlot,
  playSpringPose,
  triggerLocateHalo,
} from "./springs";
import {
  addFavoriteItem,
  cloneTabs,
  floatingBarHub,
  removeFavoriteItem,
  type FloatingBarStoreHub,
} from "./store";
import type {
  BoxSizeMode,
  BoxView,
  BoxWidth,
  DockSide,
  FloatingBarAdapter,
  FloatingBarController,
  FloatingBarItem,
  FloatingBarModule,
  FloatingBarTabConfig,
} from "./types";

export interface MountFloatingBarDeps {
  readonly hub?: FloatingBarStoreHub;
  readonly onLanguage?: (cb: () => void) => () => void;
  readonly lifetime?: Lifetime;
}

export interface MountedFloatingBar extends FloatingBarController {
  readonly adapter: FloatingBarAdapter;
  readonly ribEl: HTMLElement;
  readonly libraryEl: HTMLElement;
  isLibraryOpen(): boolean;
  isCustomizing(): boolean;
  openCustomizeModal(mode?: "fav" | "tabs", tabId?: string | null): void;
  setBoxWidth(boxId: string, w: BoxWidth): void;
  setBoxSize(boxId: string, size: BoxSizeMode): void;
  setBoxView(boxId: string, view: BoxView | null): void;
  addBox(moduleId: string, tabId?: string): boolean;
  bringBox(boxId: string): boolean;
  moveBox(boxId: string, toIndex: number): boolean;
  relayout(animate?: boolean): void;
  snapshot(): {
    readonly key: string;
    readonly favKey: string;
    readonly pinned: boolean;
    readonly openTab: string | null;
    readonly libOpen: boolean;
    readonly customizing: boolean;
    readonly favOn: boolean;
    readonly favLabels: boolean;
    readonly ribLabels: boolean;
    readonly dockSide: DockSide;
    readonly tabs: number;
    readonly favs: number;
  };
}

export const LIVE_FLOATING_BARS = new Set<MountedFloatingBar>();

function toRectBox(r: DOMRect): RectBox {
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  };
}

export function mountFloatingBar(
  adapter: FloatingBarAdapter,
  deps: MountFloatingBarDeps = {},
): MountedFloatingBar {
  const hub = deps.hub ?? floatingBarHub;
  const subscribeLanguage = deps.onLanguage ?? defaultOnLanguage;
  const life = openLifetime();
  deps.lifetime?.add(() => life.close());

  const doc = adapter.el.ownerDocument;
  const st = hub.getStore(adapter.key, adapter.favKey, adapter.defaults, () => adapter.defaultTabs());

  const bar = adapter.bar;
  bar.dataset.v61 = "on";
  bar.dataset.fb = "on";

  // ── 1. Segnaposti nella barra superiore (`fub-barre.js:188-356`)
  const catsEl = doc.createElement("div");
  catsEl.className = "svb-cats";
  catsEl.setAttribute("role", "tablist");

  const thumbEl = doc.createElement("i");
  thumbEl.className = "svb-thumb";
  thumbEl.setAttribute("aria-hidden", "true");
  catsEl.append(thumbEl);

  const addTabBtn = doc.createElement("button");
  addTabBtn.type = "button";
  addTabBtn.className = "svb-add-tab";
  addTabBtn.textContent = "+";
  addTabBtn.setAttribute("aria-label", t("barra.personalizza.nuova_scheda"));

  const utilEl = doc.createElement("div");
  utilEl.className = "svb-util";

  const libBtn = doc.createElement("button");
  libBtn.type = "button";
  libBtn.className = "gb svb-lib-btn";
  libBtn.setAttribute("aria-expanded", "false");
  libBtn.textContent = t("barra.libreria.titolo");

  const pinBtn = doc.createElement("button");
  pinBtn.type = "button";
  pinBtn.className = "gb svb-pin-btn";
  pinBtn.setAttribute("aria-pressed", String(st.pinned));
  pinBtn.setAttribute("aria-label", t("barra.menu.barra_fissa"));
  pinBtn.dataset.tip = t("barra.menu.barra_fissa");
  pinBtn.textContent = "📌";

  bar.append(catsEl, addTabBtn, utilEl, pinBtn, libBtn);

  // ── 2. Ripiano `.svb-rib.svb-v64` (dopo `adapter.ribAfter`)
  const ribEl = doc.createElement("div");
  ribEl.className = "svb-rib svb-v64";
  ribEl.dataset.v64 = "on";
  ribEl.setAttribute("role", "toolbar");
  ribEl.hidden = !st.pinned || !st.openTab;

  const boxesHost = doc.createElement("div");
  boxesHost.className = "svb-boxes";

  const moreBtnEl = doc.createElement("button");
  moreBtnEl.type = "button";
  moreBtnEl.className = "svb-more-pill";
  moreBtnEl.setAttribute("aria-haspopup", "dialog");
  moreBtnEl.hidden = true;

  ribEl.append(boxesHost, moreBtnEl);
  adapter.ribAfter.after(ribEl);

  // Stato di runtime locale all'istanza
  const lastDeckItem = new Map<string, string>();
  const boxDataByEl = new Map<HTMLElement, ResolvedBoxData>();
  let boxElements: HTMLElement[] = [];
  let overflowBoxIds: readonly string[] = [];
  let cancelRibExit: (() => void) | null = null;
  let relayoutRaf = 0;
  let lastBounds: FreeStageBounds = computeFreeBounds({
    editorRect: toRectBox(adapter.el.getBoundingClientRect()),
    libOpen: false,
    dockVisible: Boolean(adapter.dock && st.favOn),
    dockSide: hub.getDockSide(),
    editorBottomClear: adapter.bottomClearancePx ?? 0,
  });

  const allTabs = (): FloatingBarTabConfig[] => {
    const ctx = adapter.ctxTabs?.() ?? [];
    return [...st.tabs, ...ctx];
  };

  const modulesMap = (): Map<string, FloatingBarModule> =>
    new Map(adapter.modules().map((m) => [m.id, m]));

  const computeCurrentBounds = (libOpen: boolean): FreeStageBounds => {
    const editorRect = toRectBox(adapter.el.getBoundingClientRect());
    const stageRect = toRectBox(adapter.stage.getBoundingClientRect());
    const exclusions = (adapter.extraExclusions?.() ?? []).map((el) =>
      toRectBox(el.getBoundingClientRect()),
    );
    return computeFreeBounds({
      editorRect,
      stageRect: stageRect.width > 0 ? stageRect : null,
      libOpen,
      dockVisible: Boolean(adapter.dock && st.favOn),
      dockSide: hub.getDockSide(),
      dockSize: adapter.dock
        ? {
            width: adapter.dock.offsetWidth || 52,
            height: adapter.dock.offsetHeight || 52,
          }
        : undefined,
      exclusions,
      editorBottomClear: adapter.bottomClearancePx ?? 0,
      ribbonTopHeight: st.pinned && !ribEl.hidden ? ribEl.offsetHeight || 64 : 0,
    });
  };

  const findItemLocation = (
    itemId: string,
  ): { tabId: string; boxId: string; boxTitle: string } | null => {
    const norm = adapter.normId ? adapter.normId(itemId) : itemId;
    const mods = modulesMap();
    for (const tab of allTabs()) {
      for (const box of tab.boxes) {
        const data = resolveBoxData(box, mods, adapter);
        if (!data) continue;
        if (
          data.items.some((i) => i.id === norm) ||
          data.extraItems.some((i) => i.id === norm)
        ) {
          return { tabId: tab.id, boxId: box.id, boxTitle: data.mod.title };
        }
      }
    }
    return null;
  };

  // ── 3. Sotto-controller (Popover stack, Personalizzazione, Dock preferiti, Swatch, Libreria)
  const morePop = createMorePopoverController({
    ribEl,
    hostEl: adapter.popHost ?? adapter.el,
    getFreeBounds: () => lastBounds,
    getEditorRect: () => toRectBox(adapter.el.getBoundingClientRect()),
    getDockState: () => ({
      visible: Boolean(adapter.dock && st.favOn),
      side: hub.getDockSide(),
    }),
    onRunItem: (item, btn) => runItem(item, btn),
    lifetime: life,
  });

  const cust = createCustomizeController({
    hostEl: adapter.el,
    adapter,
    store: st,
    hub,
    onSync: () => sync(),
    onOpenLibrary: (focusSearch) => library.open(focusSearch, true),
    onOpenTab: (tabId) => openTab(tabId),
    lifetime: life,
  });

  const favDock = adapter.dock
    ? createFavoritesDock({
        dockEl: adapter.dock,
        adapter,
        store: st,
        hub,
        onMutate: (label) => cust.pushUndo(label),
        onRunItem: (item, btn) => runItem(item, btn),
        onOpenCustomize: (anchor) => cust.openModal(anchor, "fav"),
        onSideChange: (side) => {
          void hub.setDockSide(side);
          relayout(true);
        },
        lifetime: life,
      })
    : null;

  const dockSwatch = createDockStyleSwatch({
    dockEl: adapter.dock,
    utilEl,
    getFreeBounds: () => lastBounds,
    getEditorRect: () => toRectBox(adapter.el.getBoundingClientRect()),
    getDockSide: () => hub.getDockSide(),
    onSelectSide: (side) => {
      void hub.setDockSide(side);
      relayout(true);
    },
    lifetime: life,
  });

  const library = createFloatingBarLibrary({
    hostEl: adapter.el,
    adapter,
    store: st,
    isCustomizing: () => cust.isCustomizing(),
    isFavorite: (id) => st.items.includes(adapter.normId ? adapter.normId(id) : id),
    findItemLocation,
    onRunItem: (item, btn) => runItem(item, btn),
    onToggleFavorite: (id) => {
      if (favDock) {
        favDock.toggleFavorite(id);
      } else {
        cust.pushUndo("toggle-fav");
        if (st.items.includes(id)) removeFavoriteItem(st, id);
        else addFavoriteItem(st, id);
        void hub.saveStore(st);
        sync();
      }
    },
    onLocateItem: (id) => locateItem(id),
    onAddItemToBar: (id) => {
      const targetTab = st.tabs.find((tb) => tb.id === st.openTab) ?? st.tabs[0];
      const targetBox = targetTab?.boxes[0];
      if (!targetBox) return;
      cust.pushUndo("add-item");
      if (!targetBox.order) {
        const mod = modulesMap().get(targetBox.id);
        targetBox.order = [...(mod?.defaultItems ?? [])];
      }
      if (!targetBox.order.includes(id)) targetBox.order.push(id);
      void hub.saveStore(st);
      sync();
    },
    onAddCategoryToBar: (moduleId) => {
      addBox(moduleId);
    },
    onToggleCustomize: () => cust.setCustomizing(!cust.isCustomizing()),
    onStartDragItem: (itemId, ev) => cust.startExternalItemDrag(itemId, ev),
    onOpenChange: (open) => {
      libBtn.setAttribute("aria-expanded", String(open));
      relayout(true);
    },
    lifetime: life,
  });

  const runItem = (item: FloatingBarItem, anchor: HTMLElement, boxId?: string): void => {
    if (item.disabled) return;
    library.recordRecent(item.id);
    if (boxId) {
      const prev = lastDeckItem.get(boxId);
      lastDeckItem.set(boxId, item.id);
      if (prev !== item.id && morePop.isOpen()) {
        const boxEl = boxesHost.querySelector<HTMLElement>(`.fbx[data-fbx-id="${CSS.escape(boxId)}"]`);
        const slot = boxEl?.querySelector<HTMLElement>(".v64-deck-ic:last-child");
        if (slot) {
          flyChipToSlot(
            anchor.getBoundingClientRect(),
            slot.getBoundingClientRect(),
            item.icon,
            item.short ?? item.label,
            adapter.el,
            life,
          );
        }
      }
    }
    item.run(anchor);
    adapter.onAfterRun?.(item.id);
    if (!st.pinned && !item.opensPop) closeRib(false);
    sync();
  };

  const locateItem = (itemId: string): void => {
    const loc = findItemLocation(itemId);
    if (!loc) return;
    openTab(loc.tabId);
    const hit = ribEl.querySelector<HTMLElement>(`[data-fb-id="${CSS.escape(itemId)}"]`);
    if (hit) {
      triggerLocateHalo(hit, life);
      return;
    }
    const boxEl = ribEl.querySelector<HTMLElement>(`.fbx[data-fbx-id="${CSS.escape(loc.boxId)}"]`);
    if (boxEl && !boxEl.hidden) {
      triggerLocateHalo(boxEl, life);
    } else if (!moreBtnEl.hidden) {
      triggerLocateHalo(moreBtnEl, life);
    }
  };

  const placeThumb = (): void => {
    const activeHead = st.openTab
      ? catsEl.querySelector<HTMLElement>(`.svb-head[data-tab-id="${CSS.escape(st.openTab)}"]`)
      : null;
    if (!activeHead) {
      thumbEl.style.setProperty("opacity", "0");
      return;
    }
    thumbEl.style.setProperty("opacity", "1");
    thumbEl.style.setProperty("width", `${Math.max(24, activeHead.offsetWidth)}px`);
    thumbEl.style.setProperty("transform", `translateX(${activeHead.offsetLeft}px)`);
  };

  const renderTabsHead = (): void => {
    const tabs = allTabs();
    const heads: HTMLElement[] = [];
    for (const tab of tabs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "svb-head";
      btn.setAttribute("role", "tab");
      btn.dataset.tabId = tab.id;
      if (tab.ctx) btn.dataset.ctx = "true";
      const isOpen = st.openTab === tab.id && !ribEl.hidden;
      btn.setAttribute("aria-selected", String(isOpen));
      btn.dataset.active = String(isOpen);
      btn.textContent = tab.name;

      btn.addEventListener("click", () => {
        if (st.openTab === tab.id && !ribEl.hidden && !st.pinned) {
          closeRib(false);
        } else {
          openTab(tab.id);
        }
      });
      btn.addEventListener("pointerdown", (e) => {
        if (cust.isCustomizing() && !tab.ctx) cust.startTabDrag(tab.id, e);
      });
      heads.push(btn);
    }
    catsEl.replaceChildren(thumbEl, ...heads);
    addTabBtn.hidden = !cust.isCustomizing();
    placeThumb();
  };

  const renderUtil = (): void => {
    const spec = adapter.utilHtml?.();
    // Preserva `.svb-util-swatch` gestito da `dockSwatch`
    const swatchEl = utilEl.querySelector<HTMLElement>(".svb-util-swatch");
    const customWrap = doc.createElement("span");
    customWrap.className = "svb-util-custom";
    if (typeof spec === "string") {
      customWrap.innerHTML = spec;
    } else if (spec) {
      customWrap.innerHTML = spec.html;
      if (spec.vars) {
        for (const [selector, vars] of Object.entries(spec.vars)) {
          const target = customWrap.querySelector<HTMLElement>(selector);
          if (!target) continue;
          for (const [k, v] of Object.entries(vars)) target.style.setProperty(k, v);
        }
      }
    }
    utilEl.replaceChildren(...(swatchEl ? [swatchEl] : []), customWrap);
    dockSwatch.sync(adapter.dockStyle?.() ?? null, st.favOn, hub.getDockSide());
  };

  const renderBoxes = (): void => {
    boxesHost.replaceChildren();
    boxDataByEl.clear();
    boxElements = [];

    const activeTab = allTabs().find((tb) => tb.id === st.openTab);
    if (!activeTab) return;

    const mods = modulesMap();
    const customizing = cust.isCustomizing();

    activeTab.boxes.forEach((boxCfg, idx) => {
      const data = resolveBoxData(boxCfg, mods, adapter);
      if (!data) return;
      const bx = renderBoxElement(
        data,
        {
          ribLabels: st.ribLabels,
          customizing,
          lastUsedId: lastDeckItem.get(boxCfg.id),
          isFirst: idx === 0,
        },
        {
          onRunItem: (item, btn, boxId) => runItem(item, btn, boxId),
          onOpenFolderPop: (anchor, items, title, boxId) => {
            morePop.open(anchor, [{ title, items }], "box", boxId);
          },
          onCycleSize: (boxId, next) => setBoxSize(boxId, next),
          onCycleView: (boxId, next) => setBoxView(boxId, next),
          onRemoveBox: (boxId) => {
            cust.pushUndo("remove-box");
            activeTab.boxes = activeTab.boxes.filter((b) => b.id !== boxId);
            void hub.saveStore(st);
            sync();
          },
          onBoxWidthChange: (boxId, w) => setBoxWidth(boxId, w),
        },
        life,
      );

      const head = bx.querySelector<HTMLElement>(".fbx-h");
      if (head) {
        head.addEventListener("pointerdown", (e) => {
          if (cust.isCustomizing()) cust.startBoxDrag(boxCfg.id, e);
        });
      }

      boxDataByEl.set(bx, data);
      boxElements.push(bx);
      boxesHost.append(bx);
    });
  };

  const relayout = (animate = false): void => {
    if (life.closed) return;
    const isActive = adapter.active();
    bar.dataset.fb = isActive ? "on" : "off";
    adapter.el.dataset.fb = isActive ? "on" : "off";
    adapter.el.dataset.fbPinned = String(st.pinned);
    adapter.el.dataset.fbRibLabels = String(st.ribLabels);
    pinBtn.setAttribute("aria-pressed", String(st.pinned));

    if (!isActive) {
      ribEl.hidden = true;
      morePop.close(true);
      if (library.isOpen()) library.close(false);
      if (cust.isCustomizing()) cust.setCustomizing(false);
      return;
    }

    const editorRect = adapter.el.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    const libTop = computeLibraryTop({
      editorTop: editorRect.top,
      refBottom: barRect.bottom,
      bandsBottom: cust.isCustomizing() ? cust.bannerEl.getBoundingClientRect().bottom : null,
    });
    lastBounds = computeCurrentBounds(library.isOpen());
    library.syncGeometry(lastBounds, libTop);

    if (!ribEl.hidden && st.openTab) {
      const anchor = catsEl.querySelector<HTMLElement>(
        `.svb-head[data-tab-id="${CSS.escape(st.openTab)}"]`,
      );
      const res = layoutRibbon({
        key: adapter.key,
        el: adapter.el,
        ribEl,
        moreBtnEl,
        store: st,
        activeTabId: st.openTab,
        anchorEl: anchor,
        bounds: lastBounds,
        libTop,
        xlsxFxBottom: null,
        boxElements,
        boxDataOf: (bx) => boxDataByEl.get(bx) ?? null,
        animate,
        lifetime: life,
      });
      overflowBoxIds = res.overflowBoxIds;
    }

    placeThumb();
    adapter.onLayoutChange?.(lastBounds.insets);
  };

  const scheduleRelayout = (): void => {
    if (relayoutRaf || life.closed) return;
    relayoutRaf = requestAnimationFrame(() => {
      relayoutRaf = 0;
      relayout(false);
    });
  };

  const openTab = (tabId: string | null): void => {
    cancelRibExit?.();
    cancelRibExit = null;
    if (!tabId) {
      closeRib(false);
      return;
    }
    const exists = allTabs().some((tb) => tb.id === tabId);
    if (!exists) return;
    const wasHidden = ribEl.hidden;
    st.openTab = tabId;
    if (!allTabs().find((tb) => tb.id === tabId)?.ctx) st.lastTab = tabId;
    ribEl.hidden = false;
    void hub.saveStore(st);
    sync();
    if (wasHidden) {
      playSpringPose(ribEl, "bloom", { y: -6, scale: 0.98, opacity: 0 }, { y: 0, scale: 1, opacity: 1 }, life);
    }
  };

  const closeRib = (immediate = false): void => {
    morePop.close(true);
    if (ribEl.hidden) return;
    st.openTab = null;
    renderTabsHead();
    if (immediate) {
      cancelRibExit?.();
      ribEl.hidden = true;
      relayout(false);
      return;
    }
    cancelRibExit = exitInterruptible(
      ribEl,
      {
        kind: "closeRib",
        keyframes: [
          { opacity: 1, transform: "translateY(0px)" },
          { opacity: 0, transform: "translateY(-6px)" },
        ],
        isStillClosing: () => st.openTab === null,
      },
      () => {
        if (st.openTab === null) {
          ribEl.hidden = true;
          relayout(false);
        }
      },
      life,
    );
  };

  const sync = (): void => {
    if (life.closed) return;
    if (!adapter.active()) {
      relayout(false);
      return;
    }
    renderTabsHead();
    renderUtil();
    renderBoxes();
    favDock?.sync();
    if (library.isOpen()) library.paint();
    relayout(false);
  };

  const setPinned = (pinned: boolean): void => {
    cust.pushUndo("toggle-pinned");
    st.pinned = pinned;
    if (pinned) {
      const target = st.openTab ?? st.lastTab ?? st.tabs[0]?.id ?? null;
      if (target) openTab(target);
    } else {
      closeRib(false);
    }
    void hub.saveStore(st);
    sync();
  };

  const setRibLabels = (on: boolean): void => {
    cust.pushUndo("rib-labels");
    st.ribLabels = on;
    void hub.saveStore(st);
    sync();
  };

  const setFavOn = (on: boolean): void => {
    cust.pushUndo("fav-on");
    st.favOn = on;
    void hub.saveStore(st);
    sync();
  };

  const setFavLabels = (on: boolean): void => {
    cust.pushUndo("fav-labels");
    st.favLabels = on;
    void hub.saveStore(st);
    sync();
  };

  const mutateBox = (boxId: string, fn: (box: FloatingBarTabConfig["boxes"][number]) => void): void => {
    for (const tab of st.tabs) {
      const box = tab.boxes.find((b) => b.id === boxId);
      if (box) {
        cust.pushUndo("mutate-box");
        fn(box);
        void hub.saveStore(st);
        sync();
        return;
      }
    }
  };

  const setBoxWidth = (boxId: string, w: BoxWidth): void => mutateBox(boxId, (b) => { b.w = w; });
  const setBoxSize = (boxId: string, size: BoxSizeMode): void => mutateBox(boxId, (b) => { b.size = size; });
  const setBoxView = (boxId: string, view: BoxView | null): void => mutateBox(boxId, (b) => { b.view = view; });

  const addBox = (moduleId: string, tabId?: string): boolean => {
    const mod = modulesMap().get(moduleId);
    const tab = st.tabs.find((tb) => tb.id === (tabId ?? st.openTab)) ?? st.tabs[0];
    if (!mod || !tab) return false;
    if (tab.boxes.some((b) => b.id === moduleId)) return false;
    cust.pushUndo("add-box");
    tab.boxes.push({ id: moduleId, w: "fit", size: "auto", view: null, order: null, extra: [] });
    void hub.saveStore(st);
    sync();
    return true;
  };

  const bringBox = (boxId: string): boolean => {
    for (const tab of st.tabs) {
      const idx = tab.boxes.findIndex((b) => b.id === boxId);
      if (idx >= 0) {
        if (idx > 0) {
          cust.pushUndo("bring-box");
          const [moved] = tab.boxes.splice(idx, 1);
          tab.boxes.unshift(moved!);
          void hub.saveStore(st);
        }
        openTab(tab.id);
        return true;
      }
    }
    return false;
  };

  const moveBox = (boxId: string, toIndex: number): boolean => {
    const tab = st.tabs.find((tb) => tb.id === st.openTab) ?? st.tabs[0];
    if (!tab) return false;
    const from = tab.boxes.findIndex((b) => b.id === boxId);
    if (from < 0) return false;
    const clamped = Math.max(0, Math.min(tab.boxes.length - 1, Math.floor(toIndex)));
    if (from === clamped) return true;
    cust.pushUndo("move-box");
    const [moved] = tab.boxes.splice(from, 1);
    tab.boxes.splice(clamped, 0, moved!);
    void hub.saveStore(st);
    sync();
    return true;
  };

  const resetDefaults = (): void => {
    cust.pushUndo("reset");
    const defTabs = cloneTabs(adapter.defaultTabs());
    st.pinned = true;
    st.ribLabels = true;
    st.favOn = true;
    st.favLabels = false;
    st.items = st.defaults.slice();
    st.tabs = defTabs;
    st.openTab = defTabs[0]?.id ?? null;
    st.lastTab = defTabs[0]?.id ?? null;
    st.seq = 1;
    void hub.saveStore(st);
    sync();
  };

  // ── 4. Eventi, tastiera, ResizeObserver e cambio lingua
  life.listen(libBtn, "click", () => library.toggle(true));
  life.listen(pinBtn, "click", () => setPinned(!st.pinned));
  life.listen(addTabBtn, "click", () => {
    cust.pushUndo("add-tab");
    st.seq += 1;
    const newTab: FloatingBarTabConfig = {
      id: `tab-${st.seq}`,
      name: `${t("barra.personalizza.nuova_scheda")} ${st.seq}`,
      icon: "grid",
      boxes: [],
    };
    st.tabs.push(newTab);
    openTab(newTab.id);
  });

  life.listen(moreBtnEl, "click", () => {
    if (morePop.isOpen() && morePop.kind() === "more") {
      morePop.close(false);
      return;
    }
    const sections = overflowBoxIds
      .map((id) => {
        const bx = boxElements.find((el) => el.dataset.fbxId === id);
        const data = bx ? boxDataByEl.get(bx) : null;
        return data ? { title: data.mod.title, items: [...data.items, ...data.extraItems] } : null;
      })
      .filter((s): s is { title: string; items: FloatingBarItem[] } => s !== null);
    if (sections.length > 0) morePop.open(moreBtnEl, sections, "more");
  });

  life.listen(utilEl, "click", (e) => {
    const act = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-fb-u], [data-util-act]") : null;
    const key = act?.dataset.fbU ?? act?.dataset.utilAct;
    if (act && key) adapter.onUtil?.(key, act);
  });

  // Tastiera: frecce sulle linguette, Ctrl+F1 (pin), Escape a strati
  life.listen(catsEl, "keydown", (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key !== "ArrowLeft" && ke.key !== "ArrowRight") return;
    const heads = [...catsEl.querySelectorAll<HTMLButtonElement>(".svb-head")];
    const cur = heads.findIndex((h) => h === doc.activeElement);
    if (cur < 0 || heads.length <= 1) return;
    ke.preventDefault();
    const next = ke.key === "ArrowRight" ? (cur + 1) % heads.length : (cur - 1 + heads.length) % heads.length;
    heads[next]!.focus();
    heads[next]!.click();
  });

  life.listen(adapter.el, "keydown", (e) => {
    const ke = e as KeyboardEvent;
    if (ke.ctrlKey && ke.key === "F1") {
      ke.preventDefault();
      setPinned(!st.pinned);
      return;
    }
    if (ke.key === "Escape") {
      if (morePop.isOpen()) {
        ke.preventDefault();
        morePop.close(false);
      } else if (!st.pinned && !ribEl.hidden) {
        ke.preventDefault();
        closeRib(false);
      } else if (cust.isCustomizing()) {
        ke.preventDefault();
        cust.setCustomizing(false);
      }
    }
  });

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => scheduleRelayout());
    ro.observe(adapter.el);
    ro.observe(adapter.stage);
    for (const ex of adapter.extraExclusions?.() ?? []) ro.observe(ex);
    life.add(() => ro.disconnect());
  }

  life.add(
    subscribeLanguage(() => {
      libBtn.textContent = t("barra.libreria.titolo");
      pinBtn.setAttribute("aria-label", t("barra.menu.barra_fissa"));
      addTabBtn.setAttribute("aria-label", t("barra.personalizza.nuova_scheda"));
      sync();
    }),
  );

  const unsubscribeHub = hub.subscribe((ev) => {
    if (ev.kind === "dock-side" || ev.favKey === st.favKey || ev.key === st.key) {
      scheduleRelayout();
    }
  });
  life.add(unsubscribeHub);

  const destroy = (): void => {
    if (relayoutRaf) {
      cancelAnimationFrame(relayoutRaf);
      relayoutRaf = 0;
    }
    cancelRibExit?.();
    LIVE_FLOATING_BARS.delete(controller);
    life.close();
    catsEl.remove();
    addTabBtn.remove();
    utilEl.remove();
    pinBtn.remove();
    libBtn.remove();
    ribEl.remove();
  };

  const controller: MountedFloatingBar = {
    key: adapter.key,
    favKey: st.favKey,
    state: st,
    adapter,
    ribEl,
    libraryEl: library.element,
    sync,
    getFreeBounds: () => lastBounds,
    openTab,
    closeRib,
    closeMore: (instant) => morePop.close(instant),
    openLibrary: (customize, focusSearch = true) => {
      if (customize) cust.setCustomizing(true);
      library.open(focusSearch, true);
    },
    closeLibrary: (instant) => library.close(!instant),
    setCustomizing: (on) => cust.setCustomizing(on),
    setPinned,
    setRibLabels,
    setFavOn,
    setFavLabels,
    addFav: (id) => {
      cust.pushUndo("add-fav");
      const res = addFavoriteItem(st, id);
      if (res.ok) {
        void hub.saveStore(st);
        sync();
      }
      return res;
    },
    removeFav: (id) => {
      cust.pushUndo("remove-fav");
      const res = removeFavoriteItem(st, id);
      if (res.ok) {
        void hub.saveStore(st);
        sync();
      }
      return res;
    },
    undo: () => {
      const before = cust.undoCount();
      cust.popUndo();
      return cust.undoCount() < before;
    },
    resetDefaults,
    isLibraryOpen: () => library.isOpen(),
    isCustomizing: () => cust.isCustomizing(),
    openCustomizeModal: (mode = "fav", tabId = null) => cust.openModal(libBtn, mode, tabId),
    setBoxWidth,
    setBoxSize,
    setBoxView,
    addBox,
    bringBox,
    moveBox,
    relayout,
    snapshot: () => ({
      key: st.key,
      favKey: st.favKey,
      pinned: st.pinned,
      openTab: st.openTab,
      libOpen: library.isOpen(),
      customizing: cust.isCustomizing(),
      favOn: st.favOn,
      favLabels: st.favLabels,
      ribLabels: st.ribLabels,
      dockSide: hub.getDockSide(),
      tabs: st.tabs.length,
      favs: st.items.length,
    }),
    destroy,
  };

  LIVE_FLOATING_BARS.add(controller);
  sync();
  return controller;
}
