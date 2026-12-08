// Dock dei preferiti `.pdk` sui 3 lati (`sinistra`/`destra`/`basso`) con
// scorrimento interno fino a 32 elementi, separatori e menu contestuale (`PLAN.md` T7).
// Porting fedele di `PLAN-ui/src/fub-barre.js` righe 138-149, 3692-3790, 4316-4340.
import { t } from "../../i18n/strings";
import type { Lifetime } from "../../ui/lifetime";
import { showContextMenu, type MenuItem } from "../../ui/menu";
import {
  MAX_FAV_ITEMS,
  addFavoriteItem,
  removeFavoriteItem,
  type FloatingBarStoreHub,
} from "./store";
import { fermaTastiSpento, iconInner, itemTip } from "./boxes";
import type {
  DockSide,
  FloatingBarAdapter,
  FloatingBarItem,
  FloatingBarStoreState,
} from "./types";

export interface FavoritesDockController {
  readonly railEl: HTMLElement;
  readonly addBtnEl: HTMLElement;
  sync(): void;
  toggleFavorite(itemId: string): { added: boolean; limitReached?: boolean };
  isFavorite(itemId: string): boolean;
  destroy(): void;
}

export interface FavoritesDockOptions {
  readonly dockEl: HTMLElement;
  readonly adapter: FloatingBarAdapter;
  readonly store: FloatingBarStoreState;
  readonly hub: FloatingBarStoreHub;
  readonly onMutate: (label: string) => void;
  readonly onRunItem: (item: FloatingBarItem, anchor: HTMLElement) => void;
  readonly onOpenCustomize: (anchor: HTMLElement) => void;
  readonly onSideChange: (side: DockSide) => void;
  readonly lifetime: Lifetime;
}

function applyVars(el: HTMLElement, vars: Readonly<Record<string, string>> | undefined): void {
  if (!vars) return;
  for (const [k, v] of Object.entries(vars)) {
    el.style.setProperty(k, v);
  }
}

export function createFavoritesDock(opts: FavoritesDockOptions): FavoritesDockController {
  const { dockEl, adapter, store, hub, lifetime } = opts;
  const doc = dockEl.ownerDocument;

  const railEl = doc.createElement("div");
  railEl.className = "fav-rail";
  railEl.setAttribute("role", "group");
  railEl.setAttribute("aria-label", t("barra.dock.etichetta"));

  const addBtnEl = doc.createElement("button");
  addBtnEl.type = "button";
  addBtnEl.className = "fav-add";
  addBtnEl.dataset.fav = "cust";
  addBtnEl.setAttribute("aria-label", t("barra.dock.aggiungi"));
  addBtnEl.dataset.tip = t("barra.dock.aggiungi");
  addBtnEl.textContent = "+";
  lifetime.listen(addBtnEl, "click", () => {
    opts.onOpenCustomize(addBtnEl);
  });

  // La maniglia del simulatore (`.pdk-grip`, se il dock ne ha una) resta in testa.
  const grip = dockEl.querySelector<HTMLElement>(":scope > .pdk-grip");
  if (grip) grip.after(railEl, addBtnEl);
  else dockEl.prepend(railEl, addBtnEl);

  const moveItem = (id: string, delta: -1 | 1): void => {
    const idx = store.items.indexOf(id);
    if (idx < 0) return;
    const next = idx + delta;
    if (next < 0 || next >= store.items.length) return;
    opts.onMutate("reorder-fav");
    const [entry] = store.items.splice(idx, 1);
    store.items.splice(next, 0, entry!);
    void hub.saveStore(store);
    sync();
  };

  const openItemMenu = (event: MouseEvent, itemId: string | null): void => {
    event.preventDefault();
    const curSide = hub.getDockSide();
    const items: MenuItem[] = [];
    if (itemId !== null) {
      const idx = store.items.indexOf(itemId);
      items.push({
        label: t("barra.preferiti.rimuovi"),
        run: () => {
          opts.onMutate("remove-fav");
          removeFavoriteItem(store, itemId);
          void hub.saveStore(store);
          sync();
        },
      });
      if (idx > 0) {
        items.push({
          label: t("barra.dock.sinistra"),
          run: () => moveItem(itemId, -1),
        });
      }
      if (idx >= 0 && idx < store.items.length - 1) {
        items.push({
          label: t("barra.dock.destra"),
          run: () => moveItem(itemId, 1),
        });
      }
    }
    items.push({
      label: store.favLabels ? t("barra.dock.solo_icone") : t("barra.dock.con_nomi"),
      run: () => {
        opts.onMutate("toggle-fav-labels");
        store.favLabels = !store.favLabels;
        void hub.saveStore(store);
        sync();
      },
    });
    const sides: readonly [DockSide, "barra.dock.sinistra" | "barra.dock.destra" | "barra.dock.basso"][] = [
      ["sinistra", "barra.dock.sinistra"],
      ["destra", "barra.dock.destra"],
      ["basso", "barra.dock.basso"],
    ];
    for (const [side, key] of sides) {
      items.push({
        label: `${t("barra.dock.lato")}: ${t(key)}`,
        checked: curSide === side,
        run: () => {
          opts.onSideChange(side);
        },
      });
    }
    items.push({
      label: t("barra.menu.personalizza"),
      run: () => opts.onOpenCustomize(addBtnEl),
    });
    showContextMenu(event, items);
  };

  lifetime.listen(railEl, "contextmenu", (e) => {
    const me = e as MouseEvent;
    const btn = (me.target instanceof Element ? me.target.closest<HTMLElement>(".fav-btn") : null);
    openItemMenu(me, btn?.dataset.fbId ?? null);
  });

  const sync = (): void => {
    const side = hub.getDockSide();
    dockEl.dataset.favbar = store.favOn ? "on" : "off";
    dockEl.dataset.side = side;
    dockEl.dataset.favLabels = store.favLabels ? "on" : "off";
    dockEl.hidden = !store.favOn;

    railEl.replaceChildren();
    const visibleItems = store.items.slice(0, MAX_FAV_ITEMS);

    if (visibleItems.length === 0) {
      const empty = doc.createElement("span");
      empty.className = "fav-empty";
      empty.textContent = t("barra.libreria.vuoto");
      railEl.append(empty);
      return;
    }

    for (const rawId of visibleItems) {
      if (rawId === "sep") {
        const sep = doc.createElement("i");
        sep.className = "fav-sep";
        sep.setAttribute("role", "separator");
        sep.dataset.sep = "true";
        railEl.append(sep);
        continue;
      }

      const id = adapter.normId ? adapter.normId(rawId) : rawId;
      const item = adapter.resolve(id, 16);
      if (!item) continue;

      // `fub-barre.js:3730-3743`: le tre forme del bottone (riquadro, valore, figura) e il
      // nome sempre presente in `.fav-btn-lbl`, che il CSS mostra solo coi nomi accesi in basso.
      // Spenta, la voce resta `aria-disabled`: si vede (0.34) e il suggerimento dice il perché.
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "fav-btn";
      btn.dataset.fbId = item.id;
      btn.setAttribute("aria-disabled", String(item.disabled === true));
      if (item.disabled) btn.dataset.disabled = "true";
      btn.setAttribute("aria-label", item.fullLabel ?? item.label);
      if (item.hasColor) btn.style.setProperty("--fb-col", item.color || "transparent");
      applyVars(btn, item.cssVars);
      if (item.isFs && item.fsHtml) {
        btn.classList.add("fav-fs");
        btn.setAttribute("aria-haspopup", "dialog");
        btn.dataset.tip = item.fullLabel ?? item.label;
        btn.innerHTML = item.fsHtml;
      } else {
        btn.dataset.tip = itemTip(item);
        const lbl = doc.createElement("span");
        lbl.className = "fav-btn-lbl";
        lbl.textContent = item.short ?? item.label;
        if (item.val) {
          btn.classList.add("fav-val");
          const v = doc.createElement("span");
          v.textContent = item.val;
          btn.append(v);
        } else if (item.customHtml) {
          btn.classList.add("fav-custom");
          btn.innerHTML = item.customHtml;
          btn.append(lbl);
        } else {
          btn.setAttribute("aria-pressed", String(item.on === true));
          if (item.hasColor && !item.color) btn.dataset.nocol = "true";
          const inner = iconInner(doc, item, false);
          if (inner) btn.append(inner);
          btn.append(lbl);
        }
      }

      btn.addEventListener("click", () => {
        if (item.disabled) return;
        opts.onRunItem(item, btn);
      });
      if (item.disabled) fermaTastiSpento(btn, (type, fn) => btn.addEventListener(type, fn));
      railEl.append(btn);
    }
  };

  const toggleFavorite = (itemId: string): { added: boolean; limitReached?: boolean } => {
    const id = adapter.normId ? adapter.normId(itemId) : itemId;
    if (store.items.includes(id)) {
      opts.onMutate("remove-fav");
      removeFavoriteItem(store, id);
      void hub.saveStore(store);
      sync();
      return { added: false };
    }
    const res = addFavoriteItem(store, id);
    if (!res.ok) {
      return { added: false, limitReached: res.reason === "limit" };
    }
    opts.onMutate("add-fav");
    void hub.saveStore(store);
    sync();
    return { added: true };
  };

  const unsubscribe = hub.subscribe((ev) => {
    if (ev.kind === "dock-side" || (ev.kind === "fav" && ev.favKey === store.favKey)) {
      sync();
    }
  });
  lifetime.add(unsubscribe);

  const destroy = (): void => {
    unsubscribe();
    railEl.remove();
    addBtnEl.remove();
  };
  lifetime.add(destroy);

  sync();

  return {
    railEl,
    addBtnEl,
    sync,
    toggleFavorite,
    isFavorite: (itemId) => store.items.includes(adapter.normId ? adapter.normId(itemId) : itemId),
    destroy,
  };
}
