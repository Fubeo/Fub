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
import { showContextMenu, type MenuItem } from "../../ui/menu";
import { ensureFloatingBarIcons, floatingBarIcon } from "./icons";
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
  MAX_FAV_ITEMS,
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

  const doc = adapter.el.ownerDocument;
  const st = hub.getStore(adapter.key, adapter.favKey, adapter.defaults, () => adapter.defaultTabs());

  const bar = adapter.bar;
  bar.dataset.v61 = "on";
  bar.dataset.fb = "on";

  // ── 1. Barra superiore (`fub-barre.js:188-248`): schede ferme + pastiglia
  // elastica + «+» (dentro le schede) + utilità + preferiti + Libreria.
  ensureFloatingBarIcons();
  adapter.el.dataset.fbCustomizing = "false";
  adapter.el.dataset.fbLib = "closed";
  adapter.el.dataset.fbLibNarrow = "false";

  const catsEl = doc.createElement("div");
  catsEl.className = "svb-cats";
  catsEl.setAttribute("role", "tablist");
  catsEl.setAttribute("aria-label", t("barra.schede"));

  const thumbEl = doc.createElement("i");
  thumbEl.className = "svb-thumb";
  thumbEl.setAttribute("aria-hidden", "true");
  catsEl.append(thumbEl);

  const addTabBtn = doc.createElement("button");
  addTabBtn.type = "button";
  addTabBtn.className = "svb-add-tab";
  addTabBtn.dataset.fbAddTab = "1";
  addTabBtn.setAttribute("aria-haspopup", "menu");
  addTabBtn.setAttribute("aria-label", t("barra.personalizza.nuova_scheda"));
  addTabBtn.dataset.tip = t("barra.personalizza.nuova_scheda");
  addTabBtn.innerHTML = floatingBarIcon("plus", 14);
  catsEl.append(addTabBtn);

  const utilEl = doc.createElement("span");
  utilEl.className = "svb-util";

  const sepA = doc.createElement("i");
  sepA.className = "gsep svb-sep svb-sep-a";
  const sepB = doc.createElement("i");
  sepB.className = "gsep svb-sep svb-sep-b";

  // Il bottone con la puntina mostra e nasconde la barra dei preferiti (nel
  // simulatore `data-fb="favbar"`); la barra si fissa con Ctrl+F1.
  const favBtn = doc.createElement("button");
  favBtn.type = "button";
  favBtn.className = "gb svb-favbtn";
  favBtn.dataset.fb = "favbar";
  favBtn.setAttribute("aria-label", t("barra.preferiti.barra"));
  favBtn.innerHTML = floatingBarIcon("pin", 15);

  const libBtn = doc.createElement("button");
  libBtn.type = "button";
  libBtn.className = "svb-lib-btn";
  libBtn.dataset.fbLib = "1";
  libBtn.setAttribute("aria-pressed", "false");
  libBtn.setAttribute("aria-expanded", "false");
  const libLabel = doc.createElement("span");
  libLabel.textContent = t("barra.libreria.titolo");
  libBtn.innerHTML = floatingBarIcon("library", 14);
  libBtn.append(libLabel);
  libBtn.setAttribute("aria-label", t("barra.libreria.nome"));
  libBtn.dataset.tip = t("barra.libreria.nome");

  bar.append(catsEl, utilEl, sepA, sepB, favBtn, libBtn);

  // ── 2. Ripiano `.svb-rib.svb-v64` (dopo `adapter.ribAfter`)
  const ribEl = doc.createElement("div");
  ribEl.className = "svb-rib svb-v64";
  ribEl.dataset.boxes = "on";
  ribEl.dataset.v61 = "on";
  ribEl.dataset.v64 = "on";
  ribEl.dataset.ribLabels = st.ribLabels ? "on" : "off";
  ribEl.dataset.pinned = String(st.pinned);
  ribEl.setAttribute("role", "region");
  ribEl.setAttribute("aria-label", t("barra.rib.regione"));
  ribEl.hidden = !st.pinned || !st.openTab;

  // Struttura del simulatore (`fub-barre.js:266-288`): scorrimento dei riquadri, pila «oltre il
  // bordo», «+» per aggiungere un riquadro, menu della barra, guida della larghezza.
  const boxesHost = doc.createElement("div");
  boxesHost.className = "svb-rib-scroll";

  const moreBtnEl = doc.createElement("button");
  moreBtnEl.type = "button";
  moreBtnEl.className = "svb-more-pill";
  moreBtnEl.dataset.svbMore = "1";
  moreBtnEl.setAttribute("aria-haspopup", "dialog");
  moreBtnEl.setAttribute("aria-expanded", "false");
  // Nome di partenza: `paintMorePill` lo completa coi riquadri raccolti.
  moreBtnEl.setAttribute("aria-label", t("barra.altro.etichetta"));
  moreBtnEl.hidden = true;

  const ribAddBtn = doc.createElement("button");
  ribAddBtn.type = "button";
  ribAddBtn.className = "svb-rib-add";
  ribAddBtn.dataset.fbRibAdd = "1";
  ribAddBtn.setAttribute("aria-haspopup", "menu");
  ribAddBtn.setAttribute("aria-label", t("barra.rib.aggiungi"));
  ribAddBtn.dataset.tip = t("barra.rib.aggiungi");
  ribAddBtn.innerHTML = floatingBarIcon("plus", 14);

  const ribEnd = doc.createElement("div");
  ribEnd.className = "svb-rib-end";
  const ribMenuBtn = doc.createElement("button");
  ribMenuBtn.type = "button";
  ribMenuBtn.className = "svb-rib-act svb-rib-menu";
  ribMenuBtn.dataset.svbBarmenu = "1";
  ribMenuBtn.setAttribute("aria-haspopup", "menu");
  ribMenuBtn.setAttribute("aria-expanded", "false");
  ribMenuBtn.setAttribute("aria-label", t("barra.rib.azioni"));
  ribMenuBtn.dataset.tip = t("barra.rib.azioni");
  ribMenuBtn.innerHTML = floatingBarIcon("more", 15);
  ribEnd.append(ribMenuBtn);

  ribEl.append(boxesHost, moreBtnEl, ribAddBtn, ribEnd);
  adapter.ribAfter.after(ribEl);

  // Stato di runtime locale all'istanza
  const lastDeckItem = new Map<string, string>();
  const boxDataByEl = new Map<HTMLElement, ResolvedBoxData>();
  let boxElements: HTMLElement[] = [];
  let overflowBoxIds: readonly string[] = [];
  let cancelRibExit: (() => void) | null = null;
  let ribClosing = false;
  let relayoutRaf = 0;
  let syncRaf = 0;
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

  const normId = (id: string): string => (adapter.normId ? adapter.normId(id) : id);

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
  // Come nel simulatore: barra, fascia di personalizzazione, ripiano.
  ribEl.before(cust.bannerEl);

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
    favExtras: {
      getLabels: () => st.favLabels,
      setLabels: (on) => setFavLabels(on),
      customize: (anchor) => cust.openModal(anchor, "fav"),
      hide: () => setFavOn(false),
    },
    lifetime: life,
  });
  // La maniglia del dock apre la scelta del lato, come `pdkPop(v, grip, 'side')` del simulatore.
  if (adapter.dock) {
    const dockEl = adapter.dock;
    life.listen(dockEl, "click", (e) => {
      const grip = e.target instanceof Element ? e.target.closest<HTMLElement>(".pdk-grip") : null;
      if (grip && dockEl.contains(grip)) dockSwatch.openSidePopover(grip, (e as MouseEvent).detail === 0);
    });
  }

  const library = createFloatingBarLibrary({
    hostEl: adapter.el,
    adapter,
    store: st,
    isCustomizing: () => cust.isCustomizing(),
    isFavorite: (id) => st.items.includes(adapter.normId ? adapter.normId(id) : id),
    findItemLocation,
    onRunItem: (item, btn) => runItem(item, btn),
    onToggleFavorite: (id) => toggleFavorite(id),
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
      libBtn.setAttribute("aria-pressed", String(open));
      adapter.el.dataset.fbLib = open ? "open" : "closed";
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

  /// L'icona di una scheda (`fub-barre.js` `tabIconHtml`): la sua, o quella
  /// dello strumento acceso, o del primo, o la griglia.
  const tabIconHtml = (tab: FloatingBarTabConfig): string => {
    if (tab.icon) return floatingBarIcon(tab.icon, 15);
    const mods = modulesMap();
    for (const box of tab.boxes) {
      const data = resolveBoxData(box, mods, adapter);
      if (!data) continue;
      const act = [...data.items, ...data.extraItems].find((it) => !it.isAction && it.on);
      if (act?.icon) return act.icon;
      if (data.items[0]?.icon) return data.items[0].icon;
    }
    return floatingBarIcon("grid", 15);
  };
  /// Una scheda ha lo strumento acceso (il puntino sotto la scheda).
  const tabHasActive = (tab: FloatingBarTabConfig): boolean => {
    const mods = modulesMap();
    return tab.boxes.some((box) => {
      const data = resolveBoxData(box, mods, adapter);
      return data !== null && [...data.items, ...data.extraItems].some((it) => !it.isAction && it.on === true);
    });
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
      btn.dataset.svbHead = tab.id;
      const isOpen = st.openTab === tab.id && !ribEl.hidden;
      btn.dataset.hasActive = String(tabHasActive(tab));
      btn.setAttribute("aria-selected", String(isOpen));
      btn.setAttribute("aria-haspopup", "true");
      btn.setAttribute("aria-expanded", String(isOpen));
      btn.setAttribute("aria-label", tab.name);
      btn.dataset.tip = tab.name;
      btn.dataset.active = String(isOpen);
      const ic = doc.createElement("span");
      ic.className = "svb-ic";
      ic.innerHTML = tabIconHtml(tab);
      const lbl = doc.createElement("span");
      lbl.className = "svb-lbl";
      lbl.textContent = tab.name;
      btn.append(ic, lbl);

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
    // Le schede rinascono a ogni giro: quella col fuoco (le frecce aprono la scheda
    // accanto) lo ritrova, con lo stesso posto nel giro del Tab, invece di lasciarlo al corpo.
    const focused = doc.activeElement instanceof HTMLElement && catsEl.contains(doc.activeElement)
      ? doc.activeElement.dataset.tabId
      : undefined;
    const tabStops = new Map([...catsEl.querySelectorAll<HTMLElement>(".svb-head")].map((h) => [h.dataset.tabId, h.getAttribute("tabindex")]));
    for (const h of heads) {
      const was = tabStops.get(h.dataset.tabId);
      if (was !== undefined && was !== null) h.setAttribute("tabindex", was);
    }
    catsEl.replaceChildren(thumbEl, ...heads, addTabBtn);
    if (focused !== undefined) heads.find((h) => h.dataset.tabId === focused)?.focus();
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

  const toggleFavorite = (id: string): void => {
    if (favDock) {
      favDock.toggleFavorite(id);
      return;
    }
    const key = normId(id);
    if (st.items.includes(key)) {
      cust.pushUndo("toggle-fav");
      removeFavoriteItem(st, key);
    } else {
      if (st.items.length >= MAX_FAV_ITEMS) return;
      cust.pushUndo("toggle-fav");
      addFavoriteItem(st, key);
    }
    void hub.saveStore(st);
    sync();
  };

  /** Il «+» della fascia: i riquadri che la scheda aperta non ha ancora. */
  const openAddBoxMenu = (anchor: HTMLElement): void => {
    const tab = st.tabs.find((tb) => tb.id === st.openTab);
    if (!tab) return;
    const have = new Set(tab.boxes.map((b) => b.id));
    const items: MenuItem[] = adapter
      .modules()
      .filter((m) => !have.has(m.id))
      .map((m) => ({ label: m.title, run: () => void addBox(m.id, tab.id) }));
    if (items.length === 0) items.push({ label: t("barra.rib.niente_da_aggiungere"), disabled: true });
    showContextMenu(anchor, items);
  };

  // Gli ascoltatori dei riquadri vivono quanto il disegno che li ha costruiti: a ogni ridisegno
  // si chiude la vita vecchia, altrimenti ogni `sync` lascerebbe appesi i nodi tolti.
  let boxesLife = openLifetime();
  life.add(() => boxesLife.close());

  // Firma dell'ultimo disegno dei riquadri e dati più freschi per riquadro: un `sync` che non
  // cambia niente di visibile (succede a ogni mossa del puntatore) non ricostruisce i nodi, e i
  // clic leggono comunque la voce risolta per ultima.
  let boxesSig = "";
  const freshData = new Map<string, ResolvedBoxData>();
  const freshItem = (item: FloatingBarItem, boxId: string): FloatingBarItem => {
    const data = freshData.get(boxId);
    return data?.items.find((it) => it.id === item.id) ?? data?.extraItems.find((it) => it.id === item.id) ?? item;
  };

  const renderBoxes = (): void => {
    const activeTab = allTabs().find((tb) => tb.id === st.openTab);
    const mods = modulesMap();
    const customizing = cust.isCustomizing();
    const datas = activeTab ? activeTab.boxes.map((boxCfg) => resolveBoxData(boxCfg, mods, adapter)) : [];
    freshData.clear();
    for (const d of datas) if (d) freshData.set(d.config.id, d);
    // `JSON.stringify` salta le funzioni (`run`): restano solo i dati che si vedono.
    const sig = JSON.stringify([
      activeTab?.id ?? null,
      activeTab?.ctx ?? null,
      customizing,
      st.ribLabels,
      st.items,
      activeTab?.boxes.map((b) => lastDeckItem.get(b.id) ?? null) ?? [],
      datas,
    ]);
    if (sig === boxesSig) return;
    boxesSig = sig;

    boxesLife.close();
    boxesLife = openLifetime();
    boxesHost.replaceChildren();
    boxDataByEl.clear();
    boxElements = [];

    if (!activeTab) return;
    ribAddBtn.hidden = activeTab.ctx === true;

    if (activeTab.boxes.length === 0) {
      const empty = doc.createElement("div");
      empty.className = "fbx-tab-empty";
      const msg = doc.createElement("span");
      msg.textContent = t("barra.rib.vuota");
      const add = doc.createElement("button");
      add.type = "button";
      add.dataset.fbEmptyAdd = "1";
      add.innerHTML = floatingBarIcon("plus", 13);
      const addLbl = doc.createElement("span");
      addLbl.textContent = t("barra.rib.aggiungi_riquadro");
      add.append(addLbl);
      add.addEventListener("click", () => openAddBoxMenu(add));
      empty.append(msg, add);
      boxesHost.append(empty);
      return;
    }
    activeTab.boxes.forEach((boxCfg, idx) => {
      const data = datas[idx];
      if (!data) return;
      const bx = renderBoxElement(
        data,
        {
          ribLabels: st.ribLabels,
          customizing,
          lastUsedId: lastDeckItem.get(boxCfg.id),
          isFirst: idx === 0,
          isPinned: (id) => st.items.includes(adapter.normId ? adapter.normId(id) : id),
        },
        {
          onRunItem: (item, btn, boxId) => runItem(freshItem(item, boxId), btn, boxId),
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
          onTogglePin: (id) => toggleFavorite(id),
        },
        boxesLife,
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
    ribEl.dataset.pinned = String(st.pinned);
    ribEl.dataset.ribLabels = st.ribLabels ? "on" : "off";
    favBtn.setAttribute("aria-pressed", String(st.favOn));
    favBtn.dataset.tip = st.favOn ? t("barra.preferiti.nascondi") : t("barra.menu.mostra_preferiti");

    if (!isActive) {
      ribEl.hidden = true;
      morePop.close(true);
      if (library.isOpen()) library.close(false);
      if (cust.isCustomizing()) cust.setCustomizing(false);
      return;
    }

    // `fitBar` del simulatore (`fub-barre.js:496-503`): se le schede non entrano, prima si
    // stringono, poi perdono le etichette (e la Libreria resta solo icona).
    bar.removeAttribute("data-svb-slim");
    bar.removeAttribute("data-svb-compact");
    if (catsEl.clientWidth) {
      if (catsEl.scrollWidth > catsEl.clientWidth + 1) bar.dataset.svbSlim = "true";
      if (catsEl.scrollWidth > catsEl.clientWidth + 1) bar.dataset.svbCompact = "true";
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

  const scheduleSync = (): void => {
    if (syncRaf || life.closed) return;
    syncRaf = requestAnimationFrame(() => {
      syncRaf = 0;
      sync();
    });
  };

  const openTab = (tabId: string | null): void => {
    cancelRibExit?.();
    cancelRibExit = null;
    ribClosing = false;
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
      cancelRibExit = null;
      ribClosing = false;
      ribEl.hidden = true;
      relayout(false);
      return;
    }
    cancelRibExit?.();
    // Vero finché l'uscita del ripiano è in corso, così `sync` non lo nasconde di colpo.
    ribClosing = true;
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
        ribClosing = false;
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
    // `sync` del simulatore (`fub-barre.js:3649-3691`): con la fascia fissata, tornando attiva
    // (Ctrl E in un disegno) riapre la scheda di prima; una scheda sparita la chiude.
    const tabs = allTabs();
    if (st.pinned && (!st.openTab || !tabs.some((tb) => tb.id === st.openTab))) {
      st.openTab = (tabs.find((tb) => tb.id === st.lastTab) ?? tabs[0])?.id ?? null;
    } else if (st.openTab && !tabs.some((tb) => tb.id === st.openTab)) {
      st.openTab = null;
      ribEl.hidden = true;
    }
    if (st.pinned && st.openTab) ribEl.hidden = false;
    else if (!st.openTab && !ribClosing) ribEl.hidden = true;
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
    // Cerca prima nella scheda aperta così un modulo presente in più schede non tocca la prima per sbaglio.
    const open = st.openTab ? st.tabs.find((tb) => tb.id === st.openTab) : undefined;
    const ordered = open ? [open, ...st.tabs.filter((tb) => tb !== open)] : st.tabs;
    for (const tab of ordered) {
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
  life.listen(ribAddBtn, "click", () => openAddBoxMenu(ribAddBtn));
  life.listen(ribMenuBtn, "click", () => {
    ribMenuBtn.setAttribute("aria-expanded", "true");
    showContextMenu(
      ribMenuBtn,
      [
        { label: t("barra.menu.barra_fissa"), choice: "checkbox", checked: st.pinned, run: () => setPinned(!st.pinned) },
        { label: t("barra.menu.mostra_nomi"), choice: "checkbox", checked: st.ribLabels, run: () => setRibLabels(!st.ribLabels) },
        { label: t("barra.menu.personalizza"), separator: true, run: () => cust.setCustomizing(true) },
        { label: t("barra.libreria.titolo"), run: () => library.open(false, true) },
      ],
      { onClose: () => ribMenuBtn.setAttribute("aria-expanded", "false") },
    );
  });
  life.listen(favBtn, "click", () => setFavOn(!st.favOn));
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

  // Nome della voce sotto il riquadro quando le etichette non si vedono (icone, medaglioni
  // compatti, cartella, «Mostra i nomi» spento): `fub-barre.js:4089-4105`.
  life.listen(ribEl, "pointerover", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const bx = target?.closest<HTMLElement>(".fbx");
    if (!target || !bx) return;
    const showLive =
      bx.dataset.effView === "icons" ||
      bx.dataset.compact === "true" ||
      bx.dataset.folded === "true" ||
      ribEl.dataset.ribLabels === "off";
    if (!showLive) return;
    const it = target.closest<HTMLElement>("[data-v64-name]");
    const live = bx.querySelector<HTMLElement>("[data-v64-live]");
    if (live && it?.dataset.v64Name) live.textContent = it.dataset.v64Name;
  });
  life.listen(ribEl, "pointerout", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const bx = target?.closest<HTMLElement>(".fbx");
    if (!bx) return;
    const rel = (e as PointerEvent).relatedTarget;
    if (rel instanceof Element && bx.contains(rel) && rel.closest("[data-v64-name]")) return;
    const live = bx.querySelector<HTMLElement>("[data-v64-live]");
    if (live) live.textContent = "";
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
      libLabel.textContent = t("barra.libreria.titolo");
      libBtn.setAttribute("aria-label", t("barra.libreria.nome"));
      libBtn.dataset.tip = t("barra.libreria.nome");
      favBtn.setAttribute("aria-label", t("barra.preferiti.barra"));
      catsEl.setAttribute("aria-label", t("barra.schede"));
      addTabBtn.setAttribute("aria-label", t("barra.personalizza.nuova_scheda"));
      sync();
    }),
  );

  const unsubscribeHub = hub.subscribe((ev) => {
    if (ev.kind === "dock-side") {
      scheduleRelayout();
    } else if (ev.favKey === st.favKey || ev.key === st.key) {
      scheduleSync();
    }
  });
  life.add(unsubscribeHub);

  const destroy = (): void => {
    if (relayoutRaf) {
      cancelAnimationFrame(relayoutRaf);
      relayoutRaf = 0;
    }
    if (syncRaf) {
      cancelAnimationFrame(syncRaf);
      syncRaf = 0;
    }
    cancelRibExit?.();
    LIVE_FLOATING_BARS.delete(controller);
    life.close();
    catsEl.remove();
    utilEl.remove();
    sepA.remove();
    sepB.remove();
    favBtn.remove();
    libBtn.remove();
    ribEl.remove();
    // Spenta a editor aperto (la colonna al suo posto) non resta niente che la CSS della barra legga.
    for (const name of ["v61", "fb", "svbSlim", "svbCompact"]) delete bar.dataset[name];
    for (const name of ["fb", "fbLib", "fbLibNarrow", "fbCustomizing", "fbPinned", "fbRibLabels"]) delete adapter.el.dataset[name];
    adapter.el.style.removeProperty("--fb7-lib-top");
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
      const key = normId(id);
      if (st.items.includes(key)) return { ok: false, reason: "duplicate" };
      if (st.items.length >= MAX_FAV_ITEMS) return { ok: false, reason: "limit" };
      cust.pushUndo("add-fav");
      const res = addFavoriteItem(st, key);
      if (res.ok) {
        void hub.saveStore(st);
        sync();
      }
      return res;
    },
    removeFav: (id) => {
      const key = normId(id);
      if (!st.items.includes(key)) return { ok: false, reason: "missing" };
      cust.pushUndo("remove-fav");
      const res = removeFavoriteItem(st, key);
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
  // La vita di chi ospita la barra (l'editor) la smonta per intero, non chiude solo i suoi ascolti:
  // altrimenti l'elenco globale terrebbe vivo l'editor chiuso con tutto il suo DOM (R1 lo vedeva
  // come memoria che cresce a ogni giro) e, spenta a editor aperto, i suoi pulsanti resterebbero.
  deps.lifetime?.add(destroy);
  sync();
  return controller;
}
