// Personalizzazione protetta della barra fluttuante: banner `.fb7-edit-banner`
// con Annulla a 30 passi e Ripristina annullabile, 4 percorsi di drag & drop
// bloccati fuori modifica, `spring-hold` a 380 ms, vassoi temporanei di rilascio,
// modale `.svb-cust` accessibile e azioni del menu presa (`PLAN.md` T10).
// Porting fedele di `PLAN-ui/src/fub-barre.js` righe 161-181, 669-691, 2601-3350, 3611-3689.
import { t } from "../../i18n/strings";
import { floatingBarIcon } from "./icons";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import {
  MAX_UNDO,
  addFavoriteItem,
  applyUndoSnapshot,
  captureUndoSnapshot,
  cloneTabs,
  createUndoStack,
  removeFavoriteItem,
  removeTabFromStore,
  type FloatingBarStoreHub,
} from "./store";
import type {
  FloatingBarAdapter,
  FloatingBarStoreState,
  FloatingBarTabConfig,
} from "./types";

export const SPRING_HOLD_MS = 380;

export interface GripExtraMenuItem {
  readonly id: "ico" | "lbl" | "cust" | "hide";
  readonly label: string;
  readonly pressed?: boolean;
}

export interface CustomizeController {
  readonly bannerEl: HTMLElement;
  isCustomizing(): boolean;
  setCustomizing(on: boolean): void;
  pushUndo(label: string): void;
  popUndo(): void;
  undoCount(): number;
  openModal(anchor: HTMLElement | null, mode?: "fav" | "tabs", tabId?: string | null): void;
  closeModal(): void;
  startExternalItemDrag(itemId: string, ev: PointerEvent): void;
  startBoxDrag(boxId: string, ev: PointerEvent): void;
  startTabDrag(tabId: string, ev: PointerEvent): void;
  getGripExtraItems(): readonly GripExtraMenuItem[];
  handleGripAction(actionId: string, anchor: HTMLElement): void;
  destroy(): void;
}

export interface CustomizeOptions {
  readonly hostEl: HTMLElement;
  readonly adapter: FloatingBarAdapter;
  readonly store: FloatingBarStoreState;
  readonly hub: FloatingBarStoreHub;
  readonly onSync: () => void;
  readonly onOpenLibrary: (focusSearch: boolean) => void;
  readonly onOpenTab: (tabId: string) => void;
  readonly onOpenFolderBox?: (boxId: string) => void;
  readonly onCustomizingChange?: (on: boolean) => void;
  readonly lifetime: Lifetime;
}

export function createCustomizeController(opts: CustomizeOptions): CustomizeController {
  const { hostEl, adapter, store, hub, lifetime } = opts;
  const doc = hostEl.ownerDocument;
  const undoStack = createUndoStack(MAX_UNDO);

  let customizing = false;
  let modalEl: HTMLElement | null = null;
  let modalReturnFocus: HTMLElement | null = null;
  let activeDragCleanup: (() => void) | null = null;

  // ── 1. Banner `.fb7-edit-banner` (animato `0fr -> 1fr` via CSS sotto data-fb-customizing)
  // Markup del simulatore (`fub-barre.js:251-263`): l'interno `.fb7-edit-inner` è quello che la
  // griglia `0fr → 1fr` chiude e apre.
  const bannerEl = doc.createElement("div");
  bannerEl.className = "fb7-edit-banner";
  bannerEl.setAttribute("role", "status");
  bannerEl.setAttribute("aria-live", "polite");
  bannerEl.setAttribute("aria-label", t("barra.modifica.attiva"));

  const bannerInner = doc.createElement("div");
  bannerInner.className = "fb7-edit-inner";
  const info = doc.createElement("div");
  info.className = "fb7-edit-info";
  const badge = doc.createElement("span");
  badge.className = "fb7-edit-badge";
  badge.innerHTML = floatingBarIcon("sparkle", 12);
  const badgeLbl = doc.createElement("span");
  badgeLbl.textContent = t("barra.modifica.attiva");
  badge.append(badgeLbl);
  const msgEl = doc.createElement("span");
  msgEl.className = "fb7-edit-hint";
  msgEl.textContent = t("barra.modifica.avviso");
  info.append(badge, msgEl);

  const acts = doc.createElement("div");
  acts.className = "fb7-edit-acts";
  const actBtn = (cls: string, icon: string, label: string): HTMLButtonElement => {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = cls;
    b.innerHTML = floatingBarIcon(icon, 13);
    const l = doc.createElement("span");
    l.textContent = label;
    b.append(l);
    return b;
  };
  const undoBtn = actBtn("fb7-ebtn", "undo", t("barra.modifica.annulla"));
  undoBtn.dataset.fb7Undo = "1";
  undoBtn.disabled = true;
  const undoCntEl = doc.createElement("span");
  undoCntEl.className = "fb7-undo-cnt";
  undoCntEl.hidden = true;
  undoBtn.append(undoCntEl);
  const resetBtn = actBtn("fb7-ebtn", "restore", t("barra.modifica.ripristina"));
  resetBtn.dataset.fb7Reset = "1";
  const doneBtn = actBtn("fb7-ebtn fb7-primary", "check", t("barra.modifica.fine"));
  doneBtn.dataset.fb7Done = "1";
  acts.append(undoBtn, resetBtn, doneBtn);

  bannerInner.append(info, acts);
  bannerEl.append(bannerInner);
  hostEl.prepend(bannerEl);

  const paintBanner = (): void => {
    const count = undoStack.size();
    undoCntEl.textContent = String(count);
    undoCntEl.hidden = count === 0;
    undoBtn.disabled = count === 0;
  };

  const pushUndo = (_label: string): void => {
    undoStack.push(captureUndoSnapshot(store));
    paintBanner();
  };

  const popUndo = (): void => {
    const snap = undoStack.pop();
    if (!snap) return;
    applyUndoSnapshot(store, snap);
    void hub.saveStore(store);
    paintBanner();
    opts.onSync();
  };

  const resetDefaults = (): void => {
    // Salva prima uno snapshot su undo così anche un ripristino accidentale si annulla in un clic.
    pushUndo("reset");
    const defTabs = cloneTabs(adapter.defaultTabs());
    store.pinned = true;
    store.ribLabels = true;
    store.favOn = true;
    store.favLabels = false;
    store.items = store.defaults.slice();
    store.tabs = defTabs;
    store.openTab = defTabs[0]?.id ?? null;
    store.lastTab = defTabs[0]?.id ?? null;
    store.seq = 1;
    void hub.saveStore(store);
    paintBanner();
    opts.onSync();
  };

  const setCustomizing = (on: boolean): void => {
    if (customizing === on) return;
    customizing = on;
    hostEl.dataset.fbCustomizing = String(on);
    if (!on) {
      activeDragCleanup?.();
      activeDragCleanup = null;
    }
    paintBanner();
    opts.onCustomizingChange?.(on);
    opts.onSync();
  };

  lifetime.listen(undoBtn, "click", () => popUndo());
  lifetime.listen(resetBtn, "click", () => resetDefaults());
  lifetime.listen(doneBtn, "click", () => setCustomizing(false));

  // ── 2. Drag & drop protetto (bloccato al 100% fuori modifica)
  const beginManagedDrag = (optsDrag: {
    readonly kind: "box" | "item" | "tab";
    readonly payloadId: string;
    readonly ev: PointerEvent;
    readonly onDrop: (target: Element | null, x: number, y: number) => void;
  }): void => {
    if (!customizing) return;
    optsDrag.ev.preventDefault();
    activeDragCleanup?.();

    const ghost = doc.createElement("div");
    ghost.className = "svb-drag-ghost";
    ghost.dataset.svbDrag = optsDrag.kind;
    ghost.textContent = optsDrag.payloadId;
    ghost.style.setProperty("left", `${Math.round(optsDrag.ev.clientX)}px`);
    ghost.style.setProperty("top", `${Math.round(optsDrag.ev.clientY)}px`);
    hostEl.append(ghost);
    hostEl.dataset.svbDragging = optsDrag.kind;

    // Vassoi temporanei di rilascio (es. quando il dock è nascosto)
    let favTray: HTMLElement | null = null;
    let moreTray: HTMLElement | null = null;
    if (optsDrag.kind === "item" && !store.favOn) {
      favTray = doc.createElement("div");
      favTray.className = "svb-fav-tray";
      favTray.textContent = t("barra.preferiti.copia"); // `fub-barre.js:2868`
      hostEl.append(favTray);
    }
    if (optsDrag.kind === "item") {
      moreTray = doc.createElement("div");
      moreTray.className = "svb-more-tray";
      moreTray.textContent = t("barra.altro.etichetta");
      hostEl.append(moreTray);
    }

    let holdTimer: ReturnType<typeof setTimeout> | null = null;
    let holdEl: HTMLElement | null = null;
    let finished = false;

    const clearHold = (): void => {
      if (holdTimer !== null) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      holdEl?.classList.remove("spring-hold");
      holdEl = null;
    };

    const dragLife = openLifetime();

    const cleanup = (commit: boolean, x = 0, y = 0): void => {
      if (finished) return;
      finished = true;
      clearHold();
      delete hostEl.dataset.svbDragging;
      ghost.remove();
      favTray?.remove();
      moreTray?.remove();
      dragLife.close();
      if (activeDragCleanup === cancelOnly) activeDragCleanup = null;
      if (commit) {
        const hit =
          typeof doc.elementFromPoint === "function" ? doc.elementFromPoint(x, y) : null;
        optsDrag.onDrop(hit, x, y);
      }
    };

    const cancelOnly = (): void => cleanup(false);
    activeDragCleanup = cancelOnly;

    const onMove = (e: PointerEvent): void => {
      ghost.style.setProperty("left", `${Math.round(e.clientX)}px`);
      ghost.style.setProperty("top", `${Math.round(e.clientY)}px`);

      const hit =
        typeof doc.elementFromPoint === "function"
          ? doc.elementFromPoint(e.clientX, e.clientY)
          : null;
      const head = hit?.closest<HTMLElement>(".svb-head[data-tab-id]") ?? null;
      const folder = hit?.closest<HTMLElement>(".fbx[data-folded='true']") ?? null;
      const candidate = optsDrag.kind === "item" ? head ?? folder : head;

      if (candidate !== holdEl) {
        clearHold();
        if (candidate) {
          holdEl = candidate;
          candidate.classList.add("spring-hold");
          holdTimer = setTimeout(() => {
            if (finished || holdEl !== candidate) return;
            const tabId = candidate.dataset.tabId;
            if (tabId) opts.onOpenTab(tabId);
            const fbxId = candidate.dataset.fbxId;
            if (fbxId) opts.onOpenFolderBox?.(fbxId);
            clearHold();
          }, SPRING_HOLD_MS);
        }
      }
    };

    const onUp = (e: PointerEvent): void => cleanup(true, e.clientX, e.clientY);
    const onCancel = (): void => cleanup(false);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        cleanup(false);
      }
    };

    dragLife.listen(doc, "pointermove", onMove);
    dragLife.listen(doc, "pointerup", onUp);
    dragLife.listen(doc, "pointercancel", onCancel);
    dragLife.listen(doc, "keydown", onKey);
  };

  const startExternalItemDrag = (itemId: string, ev: PointerEvent): void => {
    beginManagedDrag({
      kind: "item",
      payloadId: itemId,
      ev,
      onDrop: (hit) => {
        if (!hit) return;
        if (hit.closest(".svb-fav-tray, .pdk, .fav-rail")) {
          pushUndo("drop-fav");
          addFavoriteItem(store, itemId);
          void hub.saveStore(store);
          opts.onSync();
          return;
        }
        const targetBox = hit.closest<HTMLElement>(".fbx[data-fbx-id]");
        const tab = store.tabs.find((tb) => tb.id === store.openTab) ?? store.tabs[0];
        if (!targetBox || !tab) return;
        const box = tab.boxes.find((b) => b.id === targetBox.dataset.fbxId);
        if (!box) return;
        pushUndo("drop-item");
        if (!box.order) box.order = [itemId];
        else if (!box.order.includes(itemId)) box.order.push(itemId);
        void hub.saveStore(store);
        opts.onSync();
      },
    });
  };

  const startBoxDrag = (boxId: string, ev: PointerEvent): void => {
    beginManagedDrag({
      kind: "box",
      payloadId: boxId,
      ev,
      onDrop: (hit) => {
        const currentTab = store.tabs.find((tb) => tb.id === store.openTab);
        if (!currentTab || !hit) return;
        const srcIdx = currentTab.boxes.findIndex((b) => b.id === boxId);
        if (srcIdx < 0) return;

        // Rilascio su "+ Nuova scheda" -> crea scheda e sposta il riquadro
        if (hit.closest(".svb-add-tab")) {
          pushUndo("box-to-new-tab");
          const [moved] = currentTab.boxes.splice(srcIdx, 1);
          store.seq += 1;
          const newTab: FloatingBarTabConfig = {
            id: `tab-${store.seq}`,
            name: `${t("barra.personalizza.nuova_scheda")} ${store.seq}`,
            icon: "grid",
            boxes: moved ? [moved] : [],
          };
          store.tabs.push(newTab);
          store.openTab = newTab.id;
          store.lastTab = newTab.id;
          void hub.saveStore(store);
          opts.onSync();
          return;
        }

        // Rilascio su un'altra scheda `.svb-head`
        const head = hit.closest<HTMLElement>(".svb-head[data-tab-id]");
        if (head && head.dataset.tabId && head.dataset.tabId !== currentTab.id) {
          const dest = store.tabs.find((tb) => tb.id === head.dataset.tabId && !tb.ctx);
          if (!dest) return;
          pushUndo("move-box-tab");
          const [moved] = currentTab.boxes.splice(srcIdx, 1);
          if (moved) dest.boxes.push(moved);
          void hub.saveStore(store);
          opts.onSync();
          return;
        }

        // Riordino tra fratelli nella stessa scheda
        const targetBox = hit.closest<HTMLElement>(".fbx[data-fbx-id]");
        if (targetBox && targetBox.dataset.fbxId && targetBox.dataset.fbxId !== boxId) {
          const dstIdx = currentTab.boxes.findIndex((b) => b.id === targetBox.dataset.fbxId);
          if (dstIdx >= 0) {
            pushUndo("reorder-box");
            const [moved] = currentTab.boxes.splice(srcIdx, 1);
            if (moved) currentTab.boxes.splice(dstIdx, 0, moved);
            void hub.saveStore(store);
            opts.onSync();
          }
        }
      },
    });
  };

  const startTabDrag = (tabId: string, ev: PointerEvent): void => {
    const srcTab = store.tabs.find((tb) => tb.id === tabId);
    if (!srcTab || srcTab.ctx) return;
    beginManagedDrag({
      kind: "tab",
      payloadId: tabId,
      ev,
      onDrop: (hit) => {
        const destHead = hit?.closest<HTMLElement>(".svb-head[data-tab-id]");
        if (!destHead || !destHead.dataset.tabId || destHead.dataset.tabId === tabId) return;
        const srcIdx = store.tabs.findIndex((tb) => tb.id === tabId);
        const dstIdx = store.tabs.findIndex((tb) => tb.id === destHead.dataset.tabId && !tb.ctx);
        if (srcIdx < 0 || dstIdx < 0) return;
        pushUndo("reorder-tab");
        const [moved] = store.tabs.splice(srcIdx, 1);
        if (moved) store.tabs.splice(dstIdx, 0, moved);
        void hub.saveStore(store);
        opts.onSync();
      },
    });
  };

  // ── 3. Modale `.svb-cust` accessibile
  const closeModal = (): void => {
    if (!modalEl) return;
    modalEl.remove();
    modalEl = null;
    modalReturnFocus?.focus();
    modalReturnFocus = null;
  };

  const openModal = (
    anchor: HTMLElement | null,
    mode: "fav" | "tabs" = "fav",
    tabId: string | null = null,
  ): void => {
    closeModal();
    modalReturnFocus = anchor;
    store.custMode = mode;
    store.custTabId = tabId ?? store.openTab ?? store.tabs[0]?.id ?? null;

    const backdrop = doc.createElement("div");
    backdrop.className = "svb-cust-back";

    const dialog = doc.createElement("div");
    dialog.className = "svb-cust";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", t("barra.menu.personalizza"));

    const head = doc.createElement("div");
    head.className = "svb-cust-head";
    const h = doc.createElement("h3");
    h.textContent = t("barra.menu.personalizza");
    const closeB = doc.createElement("button");
    closeB.type = "button";
    closeB.className = "svb-cust-x";
    closeB.setAttribute("aria-label", t("barra.libreria.chiudi"));
    closeB.textContent = "×";
    closeB.addEventListener("click", closeModal);
    head.append(h, closeB);

    const body = doc.createElement("div");
    body.className = "svb-cust-body";

    const paintModalBody = (): void => {
      body.replaceChildren();
      // Sezione schede con aggiungi/rinomina/rimuovi (almeno 1 scheda protetta)
      const tabSec = doc.createElement("section");
      tabSec.className = "svb-cust-sec";
      for (const tab of store.tabs) {
        const row = doc.createElement("div");
        row.className = "svb-cust-tab-row";
        row.dataset.tabId = tab.id;
        const nameInput = doc.createElement("input");
        nameInput.type = "text";
        nameInput.value = tab.name;
        nameInput.setAttribute("aria-label", t("barra.personalizza.rinomina_scheda"));
        nameInput.addEventListener("change", () => {
          const val = nameInput.value.trim();
          if (!val || val === tab.name) return;
          pushUndo("rename-tab");
          tab.name = val;
          void hub.saveStore(store);
          opts.onSync();
        });
        const delBtn = doc.createElement("button");
        delBtn.type = "button";
        delBtn.dataset.custDelTab = tab.id;
        delBtn.disabled = store.tabs.length <= 1;
        delBtn.textContent = t("barra.personalizza.elimina_scheda");
        delBtn.addEventListener("click", () => {
          pushUndo("remove-tab");
          const res = removeTabFromStore(store, tab.id);
          if (res.ok) {
            void hub.saveStore(store);
            opts.onSync();
            paintModalBody();
          }
        });
        row.append(nameInput, delBtn);
        tabSec.append(row);
      }

      const addTabBtn = doc.createElement("button");
      addTabBtn.type = "button";
      addTabBtn.dataset.custAddTab = "1";
      addTabBtn.textContent = t("barra.personalizza.nuova_scheda");
      addTabBtn.addEventListener("click", () => {
        pushUndo("add-tab");
        store.seq += 1;
        store.tabs.push({
          id: `tab-${store.seq}`,
          name: `${t("barra.personalizza.nuova_scheda")} ${store.seq}`,
          icon: "grid",
          boxes: [],
        });
        void hub.saveStore(store);
        opts.onSync();
        paintModalBody();
      });
      tabSec.append(addTabBtn);

      // Sezione preferiti
      const favSec = doc.createElement("section");
      favSec.className = "svb-cust-sec";
      for (const item of adapter.catalog()) {
        const active = store.items.includes(item.id);
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.dataset.custFavId = item.id;
        btn.setAttribute("aria-pressed", String(active));
        btn.textContent = item.label;
        btn.addEventListener("click", () => {
          pushUndo("toggle-fav-modal");
          if (active) removeFavoriteItem(store, item.id);
          else addFavoriteItem(store, item.id);
          void hub.saveStore(store);
          opts.onSync();
          paintModalBody();
        });
        favSec.append(btn);
      }

      const resetModalBtn = doc.createElement("button");
      resetModalBtn.type = "button";
      resetModalBtn.dataset.custReset = "1";
      resetModalBtn.textContent = t("barra.menu.ripristina");
      resetModalBtn.addEventListener("click", () => {
        resetDefaults();
        paintModalBody();
      });

      body.append(tabSec, favSec, resetModalBtn);
    };

    paintModalBody();
    dialog.append(head, body);
    backdrop.append(dialog);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal();
    });
    backdrop.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
      }
    });

    doc.body.append(backdrop);
    modalEl = backdrop;
    closeB.focus();
  };

  // ── 4. Azioni del menu presa (`fbGripExtraHtml` / `fbGripAction`)
  const getGripExtraItems = (): readonly GripExtraMenuItem[] => [
    { id: "ico", label: t("barra.dock.solo_icone"), pressed: !store.favLabels },
    { id: "lbl", label: t("barra.dock.con_nomi"), pressed: store.favLabels },
    { id: "cust", label: t("barra.menu.personalizza") },
    { id: "hide", label: t(store.favOn ? "barra.dock.nascondi" : "barra.menu.mostra_preferiti") },
  ];

  const handleGripAction = (actionId: string, _anchor: HTMLElement): void => {
    if (actionId === "ico") {
      pushUndo("fav-labels-off");
      store.favLabels = false;
      void hub.saveStore(store);
      opts.onSync();
    } else if (actionId === "lbl") {
      pushUndo("fav-labels-on");
      store.favLabels = true;
      void hub.saveStore(store);
      opts.onSync();
    } else if (actionId === "cust") {
      opts.onOpenLibrary(true);
    } else if (actionId === "hide") {
      pushUndo("toggle-fav-bar");
      store.favOn = !store.favOn;
      void hub.saveStore(store);
      opts.onSync();
    }
  };

  const destroy = (): void => {
    activeDragCleanup?.();
    activeDragCleanup = null;
    closeModal();
    bannerEl.remove();
  };
  lifetime.add(destroy);

  paintBanner();

  return {
    bannerEl,
    isCustomizing: () => customizing,
    setCustomizing,
    pushUndo,
    popUndo,
    undoCount: () => undoStack.size(),
    openModal,
    closeModal,
    startExternalItemDrag,
    startBoxDrag,
    startTabDrag,
    getGripExtraItems,
    handleGripAction,
    destroy,
  };
}
