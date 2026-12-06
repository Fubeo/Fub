// Il piede del foglio di calcolo: linguette colorate con ombra scorrevole,
// «+» per un foglio nuovo, rinomina sul posto e somme della selezione (`PLAN.md` Piano 7 T40).
// Porting tipato di `xlTabs`/`xlStats`/`.xl-foot` (`PLAN-ui/src/xlsx-edit.js` 50–55, 328–353).

import { iconEl } from "../../ui/icons";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { piedeText } from "./piede-strings";

export interface FooterSheet {
  readonly id: string;
  readonly name: string;
}

export interface FooterTabColor {
  readonly id: string;
  readonly color: string | null;
}

export interface FooterSelectionStats {
  readonly count: number;
  readonly numericCount?: number;
  readonly sum: number | null;
  readonly average: number | null;
}

export interface FooterDeps {
  readonly lifetime?: Lifetime;
  readonly debounceMs?: number;
  readonly readOnly?: () => boolean;
  readonly onSelect: (sheetId: string) => void;
  readonly onInsertSheet?: () => void;
  readonly onRenameSheet?: (sheetId: string, name: string) => Promise<boolean> | boolean | void;
  readonly onContextMenu?: (sheetId: string, event: MouseEvent) => void;
  readonly fetchTabColors?: () => Promise<readonly FooterTabColor[]>;
  readonly fetchSelectionStats?: () => Promise<FooterSelectionStats | null>;
  readonly formatStatNumber?: (value: number) => string;
}

export interface FooterController {
  setSheets(sheets: readonly FooterSheet[], activeId: string): void;
  select(activeId: string): void;
  refreshTabColors(): void;
  notifySelection(multiCell: boolean): void;
  setReadOnly(readOnly: boolean): void;
  destroy(): void;
}

function defaultFormatNumber(value: number): string {
  return Number.isInteger(value)
    ? value.toLocaleString("it-IT")
    : value.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function mountFooter(host: HTMLElement, deps: FooterDeps): FooterController {
  const life = openLifetime();
  deps.lifetime?.add(() => life.close());

  const doc = host.ownerDocument;
  host.classList.add("xl-foot");

  const tabsEl = doc.createElement("div");
  tabsEl.className = "xl-sheets";
  tabsEl.setAttribute("role", "tablist");
  tabsEl.setAttribute("aria-label", piedeText("sheets"));

  const thumbEl = doc.createElement("i");
  thumbEl.className = "xl-sthumb";
  thumbEl.setAttribute("aria-hidden", "true");
  tabsEl.append(thumbEl);

  const addBtn = doc.createElement("button");
  addBtn.type = "button";
  addBtn.className = "gb xl-add";
  addBtn.dataset.add = "";
  addBtn.setAttribute("aria-label", piedeText("insertSheet"));
  addBtn.dataset.tip = piedeText("insertSheet");
  const plusIcon = iconEl("plus");
  if (plusIcon) addBtn.append(plusIcon);
  else addBtn.textContent = "+";

  const statsEl = doc.createElement("span");
  statsEl.className = "xl-stats";
  statsEl.setAttribute("aria-live", "polite");

  host.replaceChildren(tabsEl, addBtn, statsEl);

  let sheets: readonly FooterSheet[] = [];
  let activeId = "";
  let readOnly = deps.readOnly ? deps.readOnly() : false;
  const tabColors = new Map<string, string | null>();
  let colorGen = 0;
  let statsGen = 0;
  let statsTimer: ReturnType<typeof setTimeout> | null = null;
  let editingId: string | null = null;

  const syncAddButton = () => {
    addBtn.hidden = readOnly || !deps.onInsertSheet;
  };
  syncAddButton();

  const placeThumb = () => {
    const btn = tabsEl.querySelector<HTMLButtonElement>(`.xl-st[aria-selected="true"]`);
    if (!btn) {
      thumbEl.style.setProperty("opacity", "0");
      return;
    }
    thumbEl.style.setProperty("opacity", "1");
    thumbEl.style.setProperty("width", `${btn.offsetWidth}px`);
    thumbEl.style.setProperty("transform", `translateX(${btn.offsetLeft}px)`);
    if (typeof btn.scrollIntoView === "function") {
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };

  const applyColorsToDom = () => {
    for (const btn of tabsEl.querySelectorAll<HTMLButtonElement>(".xl-st")) {
      const id = btn.dataset.sheetId ?? "";
      const dot = btn.querySelector<HTMLElement>(".xl-dot");
      if (!dot) continue;
      const color = tabColors.get(id) ?? null;
      if (color) {
        dot.style.setProperty("--c", color);
        dot.dataset.colored = "1";
      } else {
        dot.style.removeProperty("--c");
        delete dot.dataset.colored;
      }
    }
  };

  const cancelRename = () => {
    if (!editingId) return;
    editingId = null;
    renderTabs();
  };

  const startRename = (sheetId: string) => {
    if (readOnly || !deps.onRenameSheet) return;
    const sheet = sheets.find((s) => s.id === sheetId);
    const btn = tabsEl.querySelector<HTMLButtonElement>(`.xl-st[data-sheet-id="${CSS.escape(sheetId)}"]`);
    if (!sheet || !btn) return;
    editingId = sheetId;
    btn.classList.add("editing");
    const span = btn.querySelector("span");
    if (!span) return;
    const input = doc.createElement("input");
    input.type = "text";
    input.value = sheet.name;
    input.setAttribute("aria-label", piedeText("renameSheet"));
    span.replaceWith(input);
    input.focus();
    input.select();

    let settled = false;
    const finish = (commit: boolean) => {
      if (settled) return;
      settled = true;
      const next = input.value.trim();
      editingId = null;
      if (commit && next.length > 0 && next !== sheet.name) {
        void Promise.resolve(deps.onRenameSheet?.(sheetId, next)).finally(() => {
          if (!life.closed) renderTabs();
        });
      } else {
        renderTabs();
      }
    };

    input.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") {
        ev.preventDefault();
        finish(true);
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        finish(false);
        btn.focus();
      }
    });
    input.addEventListener("blur", () => finish(true));
  };

  const renderTabs = () => {
    const buttons: HTMLButtonElement[] = [];
    for (const s of sheets) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "xl-st";
      btn.setAttribute("role", "tab");
      const selected = s.id === activeId;
      btn.setAttribute("aria-selected", String(selected));
      btn.tabIndex = selected ? 0 : -1;
      btn.dataset.sheetId = s.id;
      btn.dataset.tip = s.name;
      btn.title = s.name;

      const dot = doc.createElement("i");
      dot.className = "xl-dot";
      const color = tabColors.get(s.id) ?? null;
      if (color) {
        dot.style.setProperty("--c", color);
        dot.dataset.colored = "1";
      }

      const label = doc.createElement("span");
      label.textContent = s.name;
      btn.append(dot, label);
      buttons.push(btn);
    }
    tabsEl.replaceChildren(thumbEl, ...buttons);
    placeThumb();
  };

  const renderStats = (stats: FooterSelectionStats | null) => {
    statsEl.replaceChildren();
    if (!stats || stats.count <= 0) return;
    const fmt = deps.formatStatNumber ?? defaultFormatNumber;
    const addStat = (label: string, val: string) => {
      const span = doc.createElement("span");
      span.textContent = `${label} `;
      const bold = doc.createElement("b");
      bold.textContent = val;
      span.append(bold);
      statsEl.append(span);
    };
    const numericCount = stats.numericCount ?? (stats.sum !== null && stats.average !== null ? stats.count : 0);
    if (numericCount > 1 && stats.average !== null && stats.sum !== null) {
      addStat(piedeText("average"), fmt(stats.average));
      addStat(piedeText("count"), String(stats.count));
      addStat(piedeText("sum"), fmt(stats.sum));
    } else {
      addStat(piedeText("count"), String(stats.count));
    }
  };

  const clearStatsTimer = () => {
    if (statsTimer !== null) {
      clearTimeout(statsTimer);
      statsTimer = null;
    }
  };

  life.listen(tabsEl, "click", (ev) => {
    if (editingId) return;
    const btn = ev.target instanceof Element ? ev.target.closest<HTMLButtonElement>(".xl-st") : null;
    const id = btn?.dataset.sheetId;
    if (!id || id === activeId) return;
    activeId = id;
    renderTabs();
    deps.onSelect(id);
  });

  life.listen(tabsEl, "dblclick", (ev) => {
    const btn = ev.target instanceof Element ? ev.target.closest<HTMLButtonElement>(".xl-st") : null;
    const id = btn?.dataset.sheetId;
    if (id) startRename(id);
  });

  life.listen(tabsEl, "contextmenu", (ev) => {
    const me = ev as MouseEvent;
    const btn = me.target instanceof Element ? me.target.closest<HTMLButtonElement>(".xl-st") : null;
    const id = btn?.dataset.sheetId;
    if (id && deps.onContextMenu) {
      me.preventDefault();
      deps.onContextMenu(id, me);
    }
  });

  life.listen(tabsEl, "keydown", (ev) => {
    if (editingId) return;
    const ke = ev as KeyboardEvent;
    const idx = sheets.findIndex((s) => s.id === activeId);
    if (idx < 0) return;
    let nextIdx = -1;
    if (ke.key === "ArrowRight") nextIdx = (idx + 1) % sheets.length;
    else if (ke.key === "ArrowLeft") nextIdx = (idx - 1 + sheets.length) % sheets.length;
    else if (ke.key === "Home") nextIdx = 0;
    else if (ke.key === "End") nextIdx = sheets.length - 1;
    else if (ke.key === "F2") {
      ke.preventDefault();
      startRename(activeId);
      return;
    }
    if (nextIdx >= 0 && nextIdx !== idx) {
      ke.preventDefault();
      const target = sheets[nextIdx]!;
      activeId = target.id;
      renderTabs();
      tabsEl.querySelector<HTMLButtonElement>(`.xl-st[data-sheet-id="${CSS.escape(target.id)}"]`)?.focus();
      deps.onSelect(target.id);
    }
  });

  life.listen(addBtn, "click", () => {
    if (!readOnly) deps.onInsertSheet?.();
  });

  life.add(() => {
    clearStatsTimer();
    colorGen += 1;
    statsGen += 1;
    cancelRename();
    host.classList.remove("xl-foot");
    host.replaceChildren();
  });

  const refreshTabColors = () => {
    if (!deps.fetchTabColors) return;
    const gen = ++colorGen;
    void deps.fetchTabColors().then(
      (list) => {
        if (life.closed || gen !== colorGen) return;
        tabColors.clear();
        for (const item of list) tabColors.set(item.id, item.color);
        applyColorsToDom();
      },
      () => {},
    );
  };

  const notifySelection = (multiCell: boolean) => {
    clearStatsTimer();
    const gen = ++statsGen;
    if (!multiCell || !deps.fetchSelectionStats) {
      renderStats(null);
      return;
    }
    const wait = deps.debounceMs ?? 200;
    statsTimer = setTimeout(() => {
      statsTimer = null;
      void deps.fetchSelectionStats!().then(
        (stats) => {
          if (life.closed || gen !== statsGen) return;
          renderStats(stats);
        },
        () => {
          if (life.closed || gen !== statsGen) return;
          renderStats(null);
        },
      );
    }, wait);
  };

  return {
    setSheets(nextSheets, nextActiveId) {
      sheets = nextSheets;
      activeId = nextActiveId;
      renderTabs();
    },
    select(nextActiveId) {
      if (activeId === nextActiveId) return;
      activeId = nextActiveId;
      renderTabs();
    },
    refreshTabColors,
    notifySelection,
    setReadOnly(ro) {
      readOnly = ro;
      syncAddButton();
    },
    destroy() {
      life.close();
    },
  };
}
