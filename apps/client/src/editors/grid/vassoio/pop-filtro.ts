// Riquadro del filtro di colonna (`.of-pop.of-form.xl-filter`, Piano 7 T48),
// portato da `xlFilterPop` (`PLAN-ui/src/xlsx-ops.js` 189–210).
// Applica i clic con debounce di 250 ms in un solo `data.filterBy`, senza mai
// scrivere testo del file dentro `innerHTML` o `data-v`.

import { Lifetime } from "../../../ui/lifetime";
import type { FilterColumnDetail } from "../filtro";
import { filterPopText } from "./pop-filtro-strings";

export interface FilterPopoverOptions {
  readonly doc: Document;
  readonly column: string;
  readonly detail: FilterColumnDetail;
  readonly hasCriterion: boolean;
  readonly readOnly?: boolean;
  readonly debounceMs?: number;
  readonly chunkSize?: number;
  readonly onSort: (column: string, direction: "asc" | "desc") => void;
  readonly onFilterBy: (params: {
    readonly column: string;
    readonly values?: readonly string[];
    readonly blanks?: boolean;
    readonly clear?: boolean;
  }) => void;
  readonly onClose: () => void;
}

export interface FilterPopoverHandle {
  readonly element: HTMLDivElement;
  readonly focusInput: () => void;
  readonly flush: () => void;
  readonly close: () => void;
  readonly dispose: () => void;
}

interface ValueEntry {
  readonly kind: "value" | "blanks";
  readonly text: string;
  readonly searchKey: string;
  readonly count?: number;
  checked: boolean;
  button: HTMLButtonElement | null;
}

const DEFAULT_DEBOUNCE_MS = 250;
const DEFAULT_CHUNK_SIZE = 400;

export function createFilterPopover(opts: FilterPopoverOptions): FilterPopoverHandle {
  const { doc, column, detail } = opts;
  const readOnly = Boolean(opts.readOnly);
  const debounceMs = opts.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const chunkSize = opts.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const life = new Lifetime();

  const entries: ValueEntry[] = detail.values.map((v) => ({
    kind: "value",
    text: v.text,
    searchKey: v.text.toLowerCase(),
    count: v.count,
    checked: v.shown,
    button: null,
  }));
  if (detail.blanks) {
    entries.push({
      kind: "blanks",
      text: "",
      searchKey: filterPopText("blanks").toLowerCase(),
      count: detail.blanks.count,
      checked: detail.blanks.shown,
      button: null,
    });
  }

  let hasCriterion = opts.hasCriterion;
  let dirty = false;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let chunkTimer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  let currentFilter = "";
  const buttonToEntry = new WeakMap<HTMLButtonElement, ValueEntry>();

  const root = doc.createElement("div");
  root.className = "of-pop of-form xl-filter";
  root.setAttribute("role", "dialog");
  const colName = detail.header || filterPopText("columnFallback", { col: column });
  root.setAttribute("aria-label", filterPopText("filterTitle", { col: colName }));

  const makeSortBtn = (dir: "asc" | "desc"): HTMLButtonElement => {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "of-opt";
    btn.dataset.x = dir === "asc" ? "az" : "za";
    const span = doc.createElement("span");
    span.className = "of-ot";
    span.textContent =
      dir === "asc"
        ? filterPopText(detail.numeric ? "sortAscNum" : "sortAscText")
        : filterPopText(detail.numeric ? "sortDescNum" : "sortDescText");
    btn.append(span);
    if (readOnly) {
      btn.disabled = true;
      btn.title = filterPopText("readOnlyHint");
    }
    return btn;
  };

  const sortAz = makeSortBtn("asc");
  const sortZa = makeSortBtn("desc");
  const hr = doc.createElement("hr");

  const searchInput = doc.createElement("input");
  searchInput.className = "of-in";
  searchInput.type = "text";
  searchInput.placeholder = filterPopText("searchValues");
  searchInput.setAttribute("aria-label", filterPopText("searchValues"));
  searchInput.spellcheck = false;

  const listWrap = doc.createElement("div");
  listWrap.className = "xl-fos";
  listWrap.setAttribute("role", "group");
  listWrap.setAttribute("aria-label", filterPopText("valuesGroup"));

  const allBtn = doc.createElement("button");
  allBtn.type = "button";
  allBtn.className = "xl-fo";
  allBtn.setAttribute("role", "checkbox");
  allBtn.dataset.all = "";
  const allBox = doc.createElement("i");
  allBox.className = "xl-box";
  const allSpan = doc.createElement("span");
  allSpan.textContent = filterPopText("selectAll");
  allBtn.append(allBox, allSpan);
  if (readOnly) {
    allBtn.disabled = true;
    allBtn.title = filterPopText("readOnlyHint");
  }
  listWrap.append(allBtn);

  const footer = doc.createElement("div");
  footer.className = "of-row";

  const clearBtn = doc.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "of-btn";
  clearBtn.dataset.x = "clear";
  clearBtn.textContent = filterPopText("clearFilter");
  if (readOnly) clearBtn.title = filterPopText("readOnlyHint");

  const grow = doc.createElement("span");
  grow.className = "grow";

  const okBtn = doc.createElement("button");
  okBtn.type = "button";
  okBtn.className = "of-btn go";
  okBtn.dataset.x = "ok";
  okBtn.textContent = filterPopText("done");

  footer.append(clearBtn, grow, okBtn);
  root.append(sortAz, sortZa, hr, searchInput, listWrap, footer);

  const visibleEntries = (): ValueEntry[] => {
    if (!currentFilter) return entries;
    return entries.filter((e) => e.searchKey.includes(currentFilter));
  };

  const makeEntryButton = (entry: ValueEntry): HTMLButtonElement => {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "xl-fo";
    btn.setAttribute("role", "checkbox");
    btn.setAttribute("aria-checked", String(entry.checked));
    const box = doc.createElement("i");
    box.className = "xl-box";
    const label = doc.createElement("span");
    if (entry.kind === "blanks") {
      const em = doc.createElement("em");
      em.textContent = filterPopText("blanks");
      label.append(em);
    } else {
      label.textContent = entry.text;
    }
    btn.append(box, label);
    if (entry.count !== undefined) {
      const small = doc.createElement("small");
      small.textContent = String(entry.count);
      btn.append(small);
    }
    if (readOnly) {
      btn.disabled = true;
      btn.title = filterPopText("readOnlyHint");
    }
    buttonToEntry.set(btn, entry);
    entry.button = btn;
    return btn;
  };

  const syncControls = () => {
    const vis = visibleEntries();
    let checkedVis = 0;
    for (const e of vis) {
      if (e.checked) checkedVis += 1;
      if (e.button) e.button.setAttribute("aria-checked", String(e.checked));
    }
    const allState =
      vis.length === 0 ? "false" : checkedVis === vis.length ? "true" : checkedVis > 0 ? "mixed" : "false";
    allBtn.setAttribute("aria-checked", allState);
    const anyOff = entries.some((e) => !e.checked);
    clearBtn.disabled = readOnly || (!anyOff && !hasCriterion);
  };

  const clearChunkTimer = () => {
    if (chunkTimer !== null) {
      clearTimeout(chunkTimer);
      chunkTimer = null;
    }
  };

  const renderVisibleList = () => {
    clearChunkTimer();
    for (const e of entries) e.button = null;
    while (listWrap.childNodes.length > 1) {
      listWrap.removeChild(listWrap.lastChild!);
    }
    const vis = visibleEntries();
    let offset = 0;
    const appendChunk = () => {
      const end = Math.min(offset + chunkSize, vis.length);
      const frag = doc.createDocumentFragment();
      for (let i = offset; i < end; i++) {
        frag.append(makeEntryButton(vis[i]!));
      }
      listWrap.append(frag);
      offset = end;
      if (offset < vis.length && !closed) {
        chunkTimer = setTimeout(appendChunk, 0);
      }
    };
    appendChunk();
    syncControls();
  };

  const sendFilterCommand = () => {
    if (!dirty || readOnly) return;
    dirty = false;
    const allChecked = entries.every((e) => e.checked);
    if (allChecked) {
      hasCriterion = false;
      opts.onFilterBy({ column, clear: true });
      syncControls();
      return;
    }
    hasCriterion = true;
    const values = entries.filter((e) => e.kind === "value" && e.checked).map((e) => e.text);
    const blanksEntry = entries.find((e) => e.kind === "blanks");
    opts.onFilterBy({
      column,
      values,
      blanks: blanksEntry ? blanksEntry.checked : false,
    });
    syncControls();
  };

  const scheduleApply = () => {
    dirty = true;
    if (pendingTimer !== null) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      sendFilterCommand();
    }, debounceMs);
  };

  const flush = () => {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    sendFilterCommand();
  };

  const close = () => {
    if (closed) return;
    flush();
    closed = true;
    clearChunkTimer();
    life.close();
    opts.onClose();
  };

  const dispose = () => {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    clearChunkTimer();
    closed = true;
    life.close();
  };

  life.listen(root, "click", (ev) => {
    const target = ev.target instanceof Element ? ev.target.closest("button") : null;
    if (!(target instanceof HTMLButtonElement) || target.disabled) return;

    if (target.dataset.x === "az" || target.dataset.x === "za") {
      if (readOnly) return;
      const dir = target.dataset.x === "az" ? "asc" : "desc";
      dirty = false;
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      opts.onSort(column, dir);
      close();
      return;
    }
    if (target.dataset.x === "ok") {
      close();
      return;
    }
    if (target.dataset.x === "clear") {
      if (readOnly) return;
      for (const e of entries) e.checked = true;
      syncControls();
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      dirty = false;
      hasCriterion = false;
      opts.onFilterBy({ column, clear: true });
      syncControls();
      return;
    }
    if (target === allBtn) {
      if (readOnly) return;
      const turnOn = allBtn.getAttribute("aria-checked") !== "true";
      for (const e of visibleEntries()) e.checked = turnOn;
      syncControls();
      scheduleApply();
      return;
    }
    const entry = buttonToEntry.get(target);
    if (entry && !readOnly) {
      entry.checked = !entry.checked;
      syncControls();
      scheduleApply();
    }
  });

  life.listen(searchInput, "input", () => {
    currentFilter = searchInput.value.trim().toLowerCase();
    renderVisibleList();
  });

  life.listen(root, "keydown", (ev) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      close();
      return;
    }
    if (ev.key === "Enter" && ev.target === searchInput) {
      ev.preventDefault();
      close();
      return;
    }
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      const items: HTMLElement[] = [
        searchInput,
        ...Array.from(listWrap.querySelectorAll<HTMLButtonElement>(".xl-fo")),
      ];
      const idx = items.indexOf(doc.activeElement as HTMLElement);
      if (idx >= 0) {
        ev.preventDefault();
        const next = Math.max(0, Math.min(items.length - 1, idx + (ev.key === "ArrowDown" ? 1 : -1)));
        items[next]?.focus();
      }
    }
  });

  renderVisibleList();

  return {
    element: root,
    focusInput: () => searchInput.focus(),
    flush,
    close,
    dispose,
  };
}
