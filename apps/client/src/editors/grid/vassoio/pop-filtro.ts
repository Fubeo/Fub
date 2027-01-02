// Riquadro del filtro di colonna (`.of-pop.of-form.xl-filter`, Piano 7 T48),
// portato da `xlFilterPop` (`PLAN-ui/src/xlsx-ops.js` 189–210).
// Applica i clic con debounce di 250 ms in un solo `data.filterBy`, senza mai
// scrivere testo del file dentro `innerHTML` o `data-v`. Lo apre
// `core/grid-mount.ts` quando la griglia lo chiede.

import { composingKey } from "../../../kit/ime";
import { ensureOfficeIcons, officeIcon, officePop, officePopOff } from "../../../kit/office-bar";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import type { GridEngine } from "../engine";
import type { ColumnFilterRequest } from "../engine-filtro";
import type { FilterColumnDetail } from "../filtro";
import { filterPopText } from "./pop-filtro-strings";

export interface FilterFormOptions {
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
  /// Chiede di chiudere il riquadro («Fatto», un ordine scelto, Invio).
  readonly close: () => void;
}

export interface FilterFormHandle {
  /// Il riquadro si è chiuso: manda ciò che aspettava e stacca gli ascoltatori.
  readonly finish: () => void;
}

/// Il titolo del riquadro, e il suo nome accessibile.
export function filterTitle(column: string, header: string): string {
  return filterPopText("filterTitle", { col: header || filterPopText("columnFallback", { col: column }) });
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

export function fillFilterForm(root: HTMLElement, opts: FilterFormOptions): FilterFormHandle {
  const { column, detail } = opts;
  const doc = root.ownerDocument;
  const readOnly = Boolean(opts.readOnly);
  const debounceMs = opts.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const chunkSize = opts.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const life = openLifetime();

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
    // `ic('sort-az')` del simulatore, a 16 px.
    const icon = officeIcon(dir === "asc" ? "sort-az" : "sort-za", 16);
    if (icon) btn.append(icon);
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
  okBtn.className = "of-btn of-btn-pri";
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

  const finish = () => {
    if (closed) return;
    flush();
    closed = true;
    clearChunkTimer();
    life.close();
  };

  life.listen(root, "click", (ev) => {
    const target = ev.target instanceof Element ? ev.target.closest("button") : null;
    if (!(target instanceof HTMLButtonElement) || target.disabled) return;

    if (target.dataset.x === "az" || target.dataset.x === "za") {
      if (readOnly) return;
      // I valori appena scelti valgono anche se si ordina subito dopo.
      flush();
      opts.onSort(column, target.dataset.x === "az" ? "asc" : "desc");
      opts.close();
      return;
    }
    if (target.dataset.x === "ok") {
      opts.close();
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
      const visible = visibleEntries();
      // Niente da accendere o spegnere: riscrivere il filtro toglierebbe un
      // criterio che non è un elenco di valori.
      if (readOnly || visible.length === 0) return;
      const turnOn = allBtn.getAttribute("aria-checked") !== "true";
      for (const e of visible) e.checked = turnOn;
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
    if (composingKey(ev)) return;
    if (ev.key === "Enter" && ev.target === searchInput) {
      ev.preventDefault();
      opts.close();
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

  return { finish };
}

/// Apre il riquadro della colonna che la griglia chiede, con i valori letti
/// adesso. Se la lettura non arriva, o la griglia si è chiusa, non apre niente.
export async function openColumnFilter(engine: GridEngine, request: ColumnFilterRequest, lifetime: Lifetime): Promise<void> {
  const { column, at } = request;
  ensureOfficeIcons();
  const read = await engine.readColumnFilter(column);
  if (!read || lifetime.closed) {
    engine.columnFilterClosed(column);
    return;
  }
  const { detail, filtered } = read;
  let form: FilterFormHandle | null = null;
  const opened = officePop(engine.trayHost(), (el) => {
    form = fillFilterForm(el, {
      column,
      detail,
      hasCriterion: filtered,
      readOnly: !engine.writable(),
      onSort: (_column, direction) => {
        engine.command(direction === "asc" ? "data.sortAscending" : "data.sortDescending", JSON.stringify({ column }));
      },
      onFilterBy: ({ column: target, clear, values, blanks }) =>
        engine.filterColumn(target, clear ? { clear: true } : { values: values ?? [], blanks: blanks === true }),
      close: () => officePopOff(),
    });
  }, {
    cls: "of-form xl-filter",
    label: filterTitle(column, detail.header),
    at,
    focus: "input",
    lifetime,
    done: (hadFocus) => {
      form?.finish();
      engine.columnFilterClosed(column);
      // Il fuoco era nel riquadro e se n'è andato con lui: torna al foglio.
      // Se è già andato altrove (un clic fuori, un altro campo, anche la
      // pagina stessa) resta lì.
      if (!lifetime.closed && hadFocus) engine.focus();
    },
  });
  if (!opened) engine.columnFilterClosed(column);
}
