// Pannello laterale `Libreria` bianca `.fb7-library` con ricerca, navigazione
// da tastiera, segmenti Categorie/Tutte/Altre, 4 filtri, recenti (cap 5),
// localizzazione con alone e soglia 780 px docked <-> overlay (`PLAN.md` T9).
// Porting fedele di `PLAN-ui/src/fub-barre.js` righe 293-324, 692-699, 3354-3608.
import { t } from "../../i18n/strings";
import type { Lifetime } from "../../ui/lifetime";
import { notify } from "../../ui/notify";
import type { FreeStageBounds } from "./collision";
import { exitInterruptible, playSpringPose } from "./springs";
import type {
  FloatingBarAdapter,
  FloatingBarItem,
  FloatingBarStoreState,
  LibraryFilter,
  LibraryMode,
} from "./types";

export interface LibraryController {
  readonly element: HTMLElement;
  isOpen(): boolean;
  open(focusSearch?: boolean, animate?: boolean): void;
  close(animate?: boolean): void;
  toggle(focusSearch?: boolean): void;
  recordRecent(itemId: string): void;
  paint(): void;
  syncGeometry(bounds: FreeStageBounds, libTop: number): void;
  destroy(): void;
}

export interface LibraryOptions {
  readonly hostEl: HTMLElement;
  readonly adapter: FloatingBarAdapter;
  readonly store: FloatingBarStoreState;
  readonly isCustomizing: () => boolean;
  readonly isFavorite: (itemId: string) => boolean;
  readonly findItemLocation: (
    itemId: string,
  ) => { readonly tabId: string; readonly boxId: string; readonly boxTitle: string } | null;
  readonly onRunItem: (item: FloatingBarItem, anchor: HTMLElement) => void;
  readonly onToggleFavorite: (itemId: string) => void;
  readonly onLocateItem: (itemId: string) => void;
  readonly onAddItemToBar: (itemId: string) => void;
  readonly onAddCategoryToBar: (moduleId: string) => void;
  readonly onToggleCustomize: () => void;
  readonly onStartDragItem?: (itemId: string, ev: PointerEvent) => void;
  readonly onOpenChange: (open: boolean) => void;
  readonly lifetime: Lifetime;
}

const MAX_RECENTS = 5;

export function createFloatingBarLibrary(opts: LibraryOptions): LibraryController {
  const { hostEl, adapter, lifetime } = opts;
  const doc = hostEl.ownerDocument;

  let openState = false;
  let narrowOverlay = false;
  let mode: LibraryMode = "cats";
  let filter: LibraryFilter = "all";
  let query = "";
  let kbIndex = -1;
  let cancelExit: (() => void) | null = null;
  const openCats = new Set<string>();
  const recents: string[] = [];

  const aside = doc.createElement("aside");
  aside.className = "fb7-library";
  aside.setAttribute("role", "complementary");
  aside.setAttribute("aria-label", t("barra.libreria.titolo"));
  aside.hidden = true;

  // 1. Intestazione
  const header = doc.createElement("div");
  header.className = "fb7-lib-head";
  const title = doc.createElement("h3");
  title.className = "fb7-lib-title";
  title.textContent = t("barra.libreria.titolo");
  const countEl = doc.createElement("span");
  countEl.className = "fb7-lib-count";
  countEl.dataset.fb7Count = "1";
  const expandBtn = doc.createElement("button");
  expandBtn.type = "button";
  expandBtn.className = "fb7-lib-exp";
  expandBtn.dataset.fb7ExpandAll = "1";
  expandBtn.textContent = t("barra.riquadro.espandi");
  const closeBtn = doc.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "fb7-lib-close";
  closeBtn.dataset.fb7Close = "1";
  closeBtn.setAttribute("aria-label", t("barra.libreria.chiudi"));
  closeBtn.textContent = "×";
  header.append(title, countEl, expandBtn, closeBtn);

  // 2. Ricerca
  const searchWrap = doc.createElement("div");
  searchWrap.className = "fb7-lib-search";
  const searchInput = doc.createElement("input");
  searchInput.type = "search";
  searchInput.className = "fb7-lib-q";
  searchInput.dataset.fb7Q = "1";
  searchInput.placeholder = t("barra.libreria.cerca");
  searchInput.setAttribute("aria-label", t("barra.libreria.cerca"));
  const clearBtn = doc.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "fb7-lib-clear";
  clearBtn.dataset.fb7Clear = "1";
  clearBtn.setAttribute("aria-label", t("barra.libreria.chiudi"));
  clearBtn.textContent = "×";
  clearBtn.hidden = true;
  searchWrap.append(searchInput, clearBtn);

  // 3. Segmentato 3 modalità + pillola scorrevole
  const modeSeg = doc.createElement("div");
  modeSeg.className = "fb7-mode-seg";
  modeSeg.setAttribute("role", "tablist");
  const modePill = doc.createElement("i");
  modePill.className = "fb7-mode-pill";
  modePill.setAttribute("aria-hidden", "true");
  modeSeg.append(modePill);

  const modeButtons = new Map<LibraryMode, HTMLButtonElement>();
  const otherBadge = doc.createElement("span");
  otherBadge.className = "fb7-mode-badge";

  const modeDefs: readonly [LibraryMode, "barra.libreria.categorie" | "barra.libreria.tutti" | "barra.libreria.altro"][] = [
    ["cats", "barra.libreria.categorie"],
    ["all", "barra.libreria.tutti"],
    ["other", "barra.libreria.altro"],
  ];
  for (const [m, key] of modeDefs) {
    const b = doc.createElement("button");
    b.type = "button";
    b.setAttribute("role", "tab");
    b.dataset.libMode = m;
    b.setAttribute("aria-selected", String(m === mode));
    b.textContent = t(key);
    if (m === "other") b.append(" ", otherBadge);
    b.addEventListener("click", () => {
      mode = m;
      kbIndex = -1;
      paint();
    });
    modeButtons.set(m, b);
    modeSeg.append(b);
  }

  // 4. Filtri
  const filtersEl = doc.createElement("div");
  filtersEl.className = "fb7-filters";
  const filterButtons = new Map<LibraryFilter, HTMLButtonElement>();
  const filterDefs: readonly [
    LibraryFilter,
    "barra.libreria.filtro.tutti" | "barra.libreria.filtro.barra" | "barra.libreria.filtro.libreria" | "barra.libreria.filtro.preferiti",
  ][] = [
    ["all", "barra.libreria.filtro.tutti"],
    ["bar", "barra.libreria.filtro.barra"],
    ["lib", "barra.libreria.filtro.libreria"],
    ["fav", "barra.libreria.filtro.preferiti"],
  ];
  for (const [f, key] of filterDefs) {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "fb7-fchip";
    b.dataset.libFilter = f;
    b.setAttribute("aria-pressed", String(f === filter));
    b.textContent = t(key);
    b.addEventListener("click", () => {
      filter = f;
      kbIndex = -1;
      paint();
    });
    filterButtons.set(f, b);
    filtersEl.append(b);
  }

  // 5. Recenti
  const recentsEl = doc.createElement("div");
  recentsEl.className = "fb7-recents";
  recentsEl.hidden = true;

  // 6. Corpo
  const bodyEl = doc.createElement("div");
  bodyEl.className = "fb7-lib-body";

  // 7. Piede fisso CTA
  const footEl = doc.createElement("div");
  footEl.className = "fb7-lib-foot";
  const editCta = doc.createElement("button");
  editCta.type = "button";
  editCta.className = "fb7-edit-cta";
  editCta.dataset.fb7ToggleEdit = "1";
  editCta.textContent = t("barra.modifica.attiva");
  editCta.addEventListener("click", () => {
    opts.onToggleCustomize();
    paint();
  });
  footEl.append(editCta);

  aside.append(header, searchWrap, modeSeg, filtersEl, recentsEl, bodyEl, footEl);
  hostEl.append(aside);

  const syncModePill = (): void => {
    for (const [m, btn] of modeButtons) {
      btn.setAttribute("aria-selected", String(m === mode));
    }
    const active = modeButtons.get(mode);
    if (!active) return;
    modePill.style.setProperty("width", `${Math.max(44, active.offsetWidth)}px`);
    modePill.style.setProperty("transform", `translateX(${active.offsetLeft}px)`);
  };

  const matchesFilters = (item: FloatingBarItem): boolean => {
    const q = query.trim().toLowerCase();
    if (q) {
      const hay = `${item.label} ${item.short ?? ""} ${item.fullLabel ?? ""} ${item.id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    const loc = opts.findItemLocation(item.id);
    if (mode === "other" && loc !== null) return false;
    if (filter === "bar" && loc === null) return false;
    if (filter === "lib" && loc !== null) return false;
    if (filter === "fav" && !opts.isFavorite(item.id)) return false;
    return true;
  };

  const buildItemRow = (item: FloatingBarItem, customizing: boolean): HTMLElement => {
    const loc = opts.findItemLocation(item.id);
    const fav = opts.isFavorite(item.id);

    const row = doc.createElement("div");
    row.className = "fb7-item";
    row.dataset.fbId = item.id;
    row.dataset.onBar = String(loc !== null);

    const mainBtn = doc.createElement("button");
    mainBtn.type = "button";
    mainBtn.className = "fb7-item-main";
    const ic = doc.createElement("span");
    ic.className = "fb7-item-ic";
    ic.setAttribute("aria-hidden", "true");
    ic.innerHTML = item.icon;
    const lb = doc.createElement("span");
    lb.className = "fb7-item-lb";
    lb.textContent = item.fullLabel ?? item.label;
    mainBtn.append(ic, lb);
    mainBtn.addEventListener("click", () => {
      recordRecent(item.id);
      if (customizing) opts.onAddItemToBar(item.id);
      else opts.onRunItem(item, mainBtn);
    });
    if (opts.onStartDragItem) {
      mainBtn.addEventListener("pointerdown", (e) => {
        if (customizing) opts.onStartDragItem?.(item.id, e);
      });
    }

    const starBtn = doc.createElement("button");
    starBtn.type = "button";
    starBtn.className = "fb7-item-act";
    starBtn.dataset.fb7Star = "1";
    starBtn.setAttribute("aria-pressed", String(fav));
    starBtn.setAttribute("aria-label", t(fav ? "barra.preferiti.rimuovi" : "barra.preferiti.aggiungi"));
    starBtn.textContent = fav ? "★" : "☆";
    starBtn.addEventListener("click", () => {
      opts.onToggleFavorite(item.id);
      paint();
    });

    const locateBtn = doc.createElement("button");
    locateBtn.type = "button";
    locateBtn.className = "fb7-item-act";
    locateBtn.dataset.fb7Locate = "1";
    locateBtn.setAttribute("aria-label", t("barra.libreria.trova_su_barra"));
    locateBtn.textContent = "◎";
    locateBtn.addEventListener("click", () => {
      if (!opts.findItemLocation(item.id)) {
        notify(t("barra.libreria.filtro.libreria"), "info");
        return;
      }
      opts.onLocateItem(item.id);
    });

    const addBtn = doc.createElement("button");
    addBtn.type = "button";
    addBtn.className = "fb7-item-act";
    addBtn.dataset.fb7AddItem = "1";
    addBtn.setAttribute("aria-label", t("barra.modifica.attiva"));
    addBtn.textContent = "+";
    addBtn.addEventListener("click", () => {
      opts.onAddItemToBar(item.id);
      paint();
    });

    row.append(mainBtn, starBtn, locateBtn, addBtn);
    return row;
  };

  const applyKbHighlight = (): HTMLElement[] => {
    const rows = [...bodyEl.querySelectorAll<HTMLElement>(".fb7-item")];
    rows.forEach((r, idx) => {
      if (idx === kbIndex) {
        r.dataset.kb = "true";
        if (typeof r.scrollIntoView === "function") r.scrollIntoView({ block: "nearest" });
      } else {
        delete r.dataset.kb;
      }
    });
    return rows;
  };

  const paint = (): void => {
    const customizing = opts.isCustomizing();
    const catalog = adapter.catalog();
    const filtered = catalog.filter(matchesFilters);
    const otherCount = catalog.filter((it) => opts.findItemLocation(it.id) === null).length;

    countEl.textContent = `${filtered.length} / ${catalog.length}`;
    otherBadge.textContent = String(otherCount);
    clearBtn.hidden = query.length === 0;
    editCta.textContent = t(customizing ? "barra.modifica.fine" : "barra.modifica.attiva");

    for (const [f, btn] of filterButtons) {
      btn.setAttribute("aria-pressed", String(f === filter));
    }
    syncModePill();

    // Recenti (fino a 5)
    recentsEl.replaceChildren();
    const validRecents = recents
      .map((id) => catalog.find((it) => it.id === id))
      .filter((it): it is FloatingBarItem => it !== undefined);
    recentsEl.hidden = validRecents.length === 0;
    if (validRecents.length > 0) {
      const heading = doc.createElement("span");
      heading.className = "fb7-rec-lbl";
      heading.textContent = t("barra.libreria.recenti");
      recentsEl.append(heading);
      for (const item of validRecents) {
        const chip = doc.createElement("button");
        chip.type = "button";
        chip.className = "fb7-rec-chip";
        chip.dataset.fbId = item.id;
        chip.textContent = item.short ?? item.label;
        chip.addEventListener("click", () => opts.onRunItem(item, chip));
        recentsEl.append(chip);
      }
    }

    // Corpo
    bodyEl.replaceChildren();
    if (filtered.length === 0) {
      const empty = doc.createElement("div");
      empty.className = "fb7-lib-empty";
      const msg = doc.createElement("p");
      msg.textContent = t("barra.libreria.vuoto");
      const reset = doc.createElement("button");
      reset.type = "button";
      reset.className = "fb7-lib-reset";
      reset.textContent = t("barra.modifica.ripristina");
      reset.addEventListener("click", () => {
        query = "";
        searchInput.value = "";
        filter = "all";
        mode = "cats";
        kbIndex = -1;
        paint();
      });
      empty.append(msg, reset);
      bodyEl.append(empty);
      return;
    }

    if (mode === "cats" && query.trim().length === 0) {
      const mods = adapter.modules();
      const filteredSet = new Set(filtered.map((it) => it.id));
      const allOpen = mods.length > 0 && mods.every((m) => openCats.has(m.id));
      expandBtn.textContent = t(allOpen ? "barra.riquadro.compatta" : "barra.riquadro.espandi");

      for (const mod of mods) {
        const modItems = mod.defaultItems
          .map((id) => catalog.find((it) => it.id === id))
          .filter((it): it is FloatingBarItem => it !== undefined && filteredSet.has(it.id));
        if (modItems.length === 0) continue;

        const isOpenCat = openCats.has(mod.id);
        const sec = doc.createElement("section");
        sec.className = "fb7-cat";
        sec.dataset.catId = mod.id;
        sec.dataset.open = String(isOpenCat);

        const headBtn = doc.createElement("button");
        headBtn.type = "button";
        headBtn.className = "fb7-cat-head";
        headBtn.setAttribute("aria-expanded", String(isOpenCat));
        const nameSpan = doc.createElement("span");
        nameSpan.className = "fb7-cat-name";
        nameSpan.textContent = mod.title;
        headBtn.append(nameSpan);

        if (!isOpenCat) {
          const preview = doc.createElement("span");
          preview.className = "fb7-cat-prev";
          preview.setAttribute("aria-hidden", "true");
          for (const it of modItems.slice(0, 7)) {
            const ic = doc.createElement("span");
            ic.innerHTML = it.icon;
            preview.append(ic);
          }
          if (modItems.length > 7) {
            const more = doc.createElement("span");
            more.textContent = `+${modItems.length - 7}`;
            preview.append(more);
          }
          headBtn.append(preview);
        }

        headBtn.addEventListener("click", () => {
          if (openCats.has(mod.id)) openCats.delete(mod.id);
          else openCats.add(mod.id);
          paint();
        });
        sec.append(headBtn);

        if (customizing) {
          const addCatBtn = doc.createElement("button");
          addCatBtn.type = "button";
          addCatBtn.className = "fb7-cat-add";
          addCatBtn.textContent = "+";
          addCatBtn.setAttribute("aria-label", `${t("barra.modifica.attiva")}: ${mod.title}`);
          addCatBtn.addEventListener("click", () => opts.onAddCategoryToBar(mod.id));
          sec.append(addCatBtn);
        }

        if (isOpenCat) {
          const list = doc.createElement("div");
          list.className = "fb7-cat-items";
          for (const item of modItems) {
            list.append(buildItemRow(item, customizing));
          }
          sec.append(list);
        }
        bodyEl.append(sec);
      }
    } else {
      for (const item of filtered) {
        bodyEl.append(buildItemRow(item, customizing));
      }
    }

    applyKbHighlight();
  };

  const recordRecent = (itemId: string): void => {
    const idx = recents.indexOf(itemId);
    if (idx >= 0) recents.splice(idx, 1);
    recents.unshift(itemId);
    if (recents.length > MAX_RECENTS) recents.length = MAX_RECENTS;
    if (openState) paint();
  };

  const syncGeometry = (bounds: FreeStageBounds, libTop: number): void => {
    narrowOverlay = bounds.narrowLib;
    hostEl.dataset.fbLib = String(openState);
    hostEl.dataset.fbLibNarrow = String(bounds.narrowLib);
    hostEl.style.setProperty("--fb7-lib-top", `${Math.max(40, Math.round(libTop))}px`);
  };

  const open = (focusSearch = true, animate = true): void => {
    cancelExit?.();
    cancelExit = null;
    const wasOpen = openState;
    openState = true;
    aside.hidden = false;
    hostEl.dataset.fbLib = "true";
    paint();
    if (!wasOpen) {
      opts.onOpenChange(true);
      if (animate) {
        playSpringPose(aside, "soft", { x: 18, opacity: 0 }, { x: 0, opacity: 1 }, lifetime);
      }
    }
    if (focusSearch) searchInput.focus();
  };

  const close = (animate = true): void => {
    if (!openState) return;
    openState = false;
    hostEl.dataset.fbLib = "false";
    opts.onOpenChange(false);

    const finalize = (): void => {
      if (!openState) aside.hidden = true;
      const trigger = hostEl.querySelector<HTMLElement>(".svb-lib-btn");
      trigger?.focus();
    };

    if (!animate) {
      cancelExit?.();
      finalize();
      return;
    }

    cancelExit = exitInterruptible(
      aside,
      {
        kind: "closeLibrary",
        keyframes: [
          { opacity: 1, transform: "translateX(0px)" },
          { opacity: 0, transform: "translateX(14px)" },
        ],
        isStillClosing: () => !openState,
      },
      finalize,
      lifetime,
    );
  };

  // Eventi interni
  lifetime.listen(closeBtn, "click", () => close(true));
  lifetime.listen(expandBtn, "click", () => {
    const mods = adapter.modules();
    const allOpen = mods.length > 0 && mods.every((m) => openCats.has(m.id));
    if (allOpen) openCats.clear();
    else for (const m of mods) openCats.add(m.id);
    paint();
  });
  lifetime.listen(clearBtn, "click", () => {
    query = "";
    searchInput.value = "";
    kbIndex = -1;
    paint();
    searchInput.focus();
  });
  lifetime.listen(searchInput, "input", () => {
    query = searchInput.value;
    kbIndex = -1;
    paint();
  });
  lifetime.listen(aside, "keydown", (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === "Escape") {
      ke.preventDefault();
      if (query.length > 0) {
        query = "";
        searchInput.value = "";
        kbIndex = -1;
        paint();
        searchInput.focus();
      } else {
        close(true);
      }
      return;
    }
    if (ke.key === "ArrowDown" || ke.key === "ArrowUp") {
      const rows = [...bodyEl.querySelectorAll<HTMLElement>(".fb7-item")];
      if (rows.length === 0) return;
      ke.preventDefault();
      if (ke.key === "ArrowDown") kbIndex = (kbIndex + 1) % rows.length;
      else kbIndex = kbIndex <= 0 ? rows.length - 1 : kbIndex - 1;
      applyKbHighlight();
      return;
    }
    if (ke.key === "Enter" && kbIndex >= 0) {
      const rows = [...bodyEl.querySelectorAll<HTMLElement>(".fb7-item")];
      const active = rows[kbIndex];
      if (active) {
        ke.preventDefault();
        active.querySelector<HTMLButtonElement>(".fb7-item-main")?.click();
      }
    }
  });

  // In overlay (< 780 px) chiude al clic esterno
  lifetime.listen(doc, "pointerdown", (e) => {
    if (!openState || !narrowOverlay) return;
    const target = e.target;
    if (!(target instanceof Node)) return;
    if (aside.contains(target)) return;
    if (target instanceof Element && target.closest(".svb-lib-btn")) return;
    close(true);
  });

  const destroy = (): void => {
    cancelExit?.();
    aside.remove();
  };
  lifetime.add(destroy);

  return {
    element: aside,
    isOpen: () => openState,
    open,
    close,
    toggle: (focusSearch = true) => {
      if (openState) close(true);
      else open(focusSearch, true);
    },
    recordRecent,
    paint,
    syncGeometry,
    destroy,
  };
}
