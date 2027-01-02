// Il commutatore dei file aperti (`piano/cornice-finestra`, T16, `switcher.js`).
//
// - Tocco breve di Ctrl+Tab (< 170 ms, `SW_TAP`): passa subito al file precedente
//   senza aprire la tavola.
// - Tenendo giù Ctrl (o al secondo colpo entro 170 ms): apre la tavola `.sw-veil`
//   con l'elenco `.sw-list` (ordine `open-order.ts`) e l'anteprima `.sw-prev`.
// - Al rilascio di Ctrl in modalità hold, apre il file scelto nel suo riquadro.
// - Perdita del fuoco (`blur`) o `Escape`: chiude senza cambiare file.
// - `Ctrl+Invio`: usa `openDocumentAside`.
// - Clic su `.ph-doc` nella testata: apre la tavola ferma col filtro pronto.
import { t } from "../../../i18n/strings";
import { closeTabAt, openDocument, openDocumentAside, synchronize } from "../../../state/document-controller";
import { nameTab } from "../../../state/document-controller-draw";
import { documentSessions } from "../../../state/document-session";
import { activeTab, focusPane, layout, sameTab, type Tab } from "../../../state/layout";
import { leaving, takingFocus } from "../../../state/leave-pane";
import { ensureOpenOrder, openEntries, type OpenOrderEntry } from "../../../state/open-order";
import { iconEl } from "../../../ui/icons";
import type { Lifetime } from "../../../ui/lifetime";
import { closeContextMenu } from "../../../ui/menu";
import { readingOf } from "../../../ui/read-progress";
import { createPaneMap } from "./pane-map";
import { renderSwitcherPreview } from "./preview";
import { isTab } from "../../../kit/sign-key";

export const SW_TAP = 170;

export interface TabSwitcherOptions {
  readonly hold?: boolean;
  readonly mod?: string;
  readonly step?: number;
  readonly paneId?: string;
  /// Chi ha aperto la tavola con un clic aspetta anche il doppio clic: il
  /// secondo colpo, se cade ancora sopra `over`, chiude la tavola e fa `run`.
  readonly second?: { readonly over: Element; readonly run: () => void } | undefined;
}

interface SwitcherState {
  open: boolean;
  hold: boolean;
  mod: string;
  query: string;
  list: OpenOrderEntry[];
  index: number;
  host: HTMLElement | null;
  back: HTMLElement | null;
  waitTimer: ReturnType<typeof setTimeout> | null;
  pendingDir: number;
  previewAbort: AbortController | null;
}

const sw: SwitcherState = {
  open: false,
  hold: false,
  mod: "Control",
  query: "",
  list: [],
  index: 0,
  host: null,
  back: null,
  waitTimer: null,
  pendingDir: 0,
  previewAbort: null,
};

export function isTabSwitcherOpen(): boolean {
  return sw.open;
}

function norm(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function folderOf(tab: Tab): string {
  if (tab.k !== "doc") return "";
  const parts = tab.doc.split("/").filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join(" / ") : "";
}

function formatCodeOf(tab: Tab): string {
  if (tab.k !== "doc") return "";
  const dot = tab.doc.lastIndexOf(".");
  return dot >= 0 ? tab.doc.slice(dot + 1).toLowerCase() : "md";
}

function goToEntry(entry: OpenOrderEntry, aside = false): void {
  if (aside && entry.tab.k === "doc") {
    void openDocumentAside(entry.tab.doc, { gesture: true });
    return;
  }
  const showing = Object.keys(layout.panes).find((id) => {
    const cur = activeTab(id);
    return cur !== null && sameTab(cur, entry.tab);
  });
  if (showing) {
    void takingFocus(() => {
      focusPane(showing);
      void synchronize();
    });
    return;
  }
  if (entry.tab.k === "doc") {
    void openDocument(entry.tab.doc, { gesture: true });
  } else {
    void leaving((l) => {
      const pane = l.panes[entry.paneId];
      const idx = pane?.tabs.findIndex((each) => sameTab(each, entry.tab)) ?? -1;
      if (!pane || idx < 0) return false;
      pane.active = idx;
      focusPane(entry.paneId, l);
      return true;
    }, (done) => { if (done) void synchronize(); }, { command: true });
  }
}

function paintSelection(): void {
  const host = sw.host;
  if (!host) return;
  const rows = [...host.querySelectorAll<HTMLElement>(".sw-row")];
  rows.forEach((row, i) => row.setAttribute("aria-selected", String(i === sw.index)));
  const activeRow = rows[sw.index] ?? null;
  activeRow?.scrollIntoView?.({ block: "nearest" });
  const input = host.querySelector<HTMLInputElement>(".sw-q");
  const card = host.querySelector<HTMLElement>(".sw-card");
  // Il fuoco sta nel campo o, tenendo giù Ctrl, sull'elenco: la riga scelta la
  // dicono loro, perché un dialogo non può.
  for (const el of [input, host.querySelector<HTMLElement>(".sw-list")]) {
    if (!el) continue;
    if (activeRow) el.setAttribute("aria-activedescendant", activeRow.id);
    else el.removeAttribute("aria-activedescendant");
  }
  card?.toggleAttribute("data-hold", sw.hold);

  const count = host.querySelector<HTMLElement>(".sw-count");
  const total = openEntries().length;
  if (count) {
    count.textContent = sw.query.trim()
      ? t("finestra.switcher.count_filtered", { shown: String(sw.list.length), total: String(total) })
      : total === 1
        ? t("finestra.switcher.count_one")
        : t("finestra.switcher.count_many", { count: String(total) });
  }

  const foot = host.querySelector<HTMLElement>(".sw-foot");
  if (foot) {
    foot.innerHTML = sw.hold
      ? `<span><kbd>Tab</kbd> ${t("finestra.switcher.foot_next")} · <kbd>Esc</kbd> ${t("finestra.switcher.foot_close")}</span>`
      : `<span><kbd>↵</kbd> ${t("finestra.switcher.foot_open")} · <kbd>Ctrl ↵</kbd> ${t("finestra.switcher.foot_aside")} · <kbd>Esc</kbd> ${t("finestra.switcher.foot_close")}</span>`;
  }

  sw.previewAbort?.abort();
  sw.previewAbort = new AbortController();
  const prev = host.querySelector<HTMLElement>(".sw-prev");
  const entry = sw.list[sw.index];
  if (prev && entry) {
    const label = nameTab(entry.tab);
    const folder = folderOf(entry.tab);
    const showingPane = Object.keys(layout.panes).find((id) => {
      const cur = activeTab(id);
      return cur !== null && sameTab(cur, entry.tab);
    });
    const where = !showingPane
      ? t("finestra.tree.open_hidden")
      : showingPane === layout.focus
        ? t("finestra.tree.open_visible")
        : t("finestra.switcher.other_pane");
    const text = entry.tab.k === "doc" ? documentSessions.get(entry.tab.doc)?.text() : undefined;
    void renderSwitcherPreview({
      tab: entry.tab,
      label,
      folder,
      where,
      text,
      reading: entry.tab.k === "doc" ? readingOf(entry.tab.doc) : null,
      host: prev,
      signal: sw.previewAbort.signal,
    });
  } else if (prev) {
    prev.replaceChildren();
  }
}

function renderList(): void {
  const host = sw.host;
  if (!host) return;
  const listEl = host.querySelector<HTMLElement>(".sw-list");
  if (!listEl) return;

  const all = openEntries();
  const words = norm(sw.query).split(/\s+/).filter(Boolean);
  sw.list = all.filter((entry) => {
    if (words.length === 0) return true;
    const hay = norm(`${nameTab(entry.tab)} ${folderOf(entry.tab)} ${formatCodeOf(entry.tab)}`);
    return words.every((w) => hay.includes(w));
  });
  sw.index = Math.max(0, Math.min(sw.index, Math.max(0, sw.list.length - 1)));

  if (sw.list.length === 0) {
    const empty = document.createElement("p");
    empty.className = "sw-none";
    empty.textContent = all.length === 0
      ? t("finestra.switcher.empty")
      : t("finestra.switcher.none", { query: sw.query.trim() });
    listEl.replaceChildren(empty);
    paintSelection();
    return;
  }

  const many = Object.keys(layout.panes).length > 1;
  const nodes: HTMLElement[] = sw.list.map((entry, idx) => {
    const row = document.createElement("div");
    row.className = "sw-row";
    row.id = `sw-o-${idx}`;
    row.setAttribute("role", "option");
    row.dataset.i = String(idx);
    row.setAttribute("aria-selected", "false");

    const fmt = document.createElement("span");
    fmt.className = "sw-f";
    const code = formatCodeOf(entry.tab);
    if (code) {
      const chip = document.createElement("i");
      chip.className = "ph-chip";
      chip.dataset.f = code;
      chip.textContent = code.toUpperCase();
      fmt.append(chip);
    } else {
      const ico = iconEl("layout-dashboard");
      if (ico) fmt.append(ico);
    }

    const title = document.createElement("span");
    title.className = "sw-t";
    title.textContent = nameTab(entry.tab);

    const dir = document.createElement("span");
    dir.className = "sw-d";
    dir.textContent = folderOf(entry.tab) || (entry.tab.k === "doc" ? t("finestra.switcher.vault") : "");

    const where = document.createElement("span");
    where.className = "sw-w";
    const vis = Object.keys(layout.panes).some((id) => {
      const cur = activeTab(id);
      return cur !== null && sameTab(cur, entry.tab);
    });
    if (vis) where.dataset.vis = "";
    if (many) {
      where.append(
        createPaneMap(layout.tree, (id) => {
          const cur = activeTab(id);
          return cur !== null && sameTab(cur, entry.tab);
        }),
      );
    } else {
      where.append(document.createElement("i"));
    }

    // Una voce di un elenco non può contenere un pulsante: la crocetta è del
    // mouse, e dalla tastiera si chiude con Canc, che la riga dichiara.
    row.setAttribute("aria-keyshortcuts", "Delete");
    const closeBtn = document.createElement("span");
    closeBtn.className = "sw-x";
    closeBtn.title = t("finestra.head.close_file");
    closeBtn.setAttribute("aria-hidden", "true");
    const xIco = iconEl("x");
    if (xIco) closeBtn.append(xIco);

    row.append(fmt, title, dir, where, closeBtn);
    return row;
  });

  listEl.replaceChildren(...nodes);
  paintSelection();
}

function stepSelection(delta: number): void {
  const n = sw.list.length;
  if (n === 0) return;
  sw.index = ((sw.index + delta) % n + n) % n;
  paintSelection();
}

function pickCurrent(aside = false): void {
  const chosen = sw.list[sw.index] ?? null;
  closeTabSwitcher(chosen !== null);
  if (chosen) goToEntry(chosen, aside);
}

function closeEntryAt(idx: number): void {
  const entry = sw.list[idx];
  if (!entry) return;
  const closing: Promise<void>[] = [];
  for (const [paneId, p] of Object.entries(layout.panes)) {
    for (let i = p.tabs.length - 1; i >= 0; i--) {
      if (sameTab(p.tabs[i]!, entry.tab)) closing.push(closeTabAt(paneId, i));
    }
  }
  // Una scheda che tiene del testo non confermato resta aperta, col fuoco nel suo
  // campo: la tavola lo coprirebbe. Una che ha aspettato l'host se n'è andata, e
  // l'elenco si rifà.
  const { host } = sw;
  void Promise.all(closing).then(() => {
    if (!sw.open || sw.host !== host) return;
    if (openEntries().some((each) => sameTab(each.tab, entry.tab))) closeTabSwitcher(true);
    else if (sw.list.some((each) => sameTab(each.tab, entry.tab))) renderList();
  });
  if (openEntries().length === 0) {
    closeTabSwitcher(false);
    return;
  }
  renderList();
}

/// Dove sta il fuoco a tavola aperta: nel campo del filtro o, tenendo giù
/// Ctrl, sull'elenco.
function focusSwitcher(): void {
  sw.host?.querySelector<HTMLElement>(sw.hold ? ".sw-list" : ".sw-q")?.focus({ preventScroll: true });
}

/// Chiude la tavola del commutatore.
export function closeTabSwitcher(ran = false): void {
  if (sw.waitTimer !== null) {
    clearTimeout(sw.waitTimer);
    sw.waitTimer = null;
  }
  if (!sw.open) return;
  sw.open = false;
  sw.hold = false;
  sw.previewAbort?.abort();
  sw.previewAbort = null;
  const host = sw.host;
  sw.host = null;
  host?.remove();
  if (!ran && sw.back && sw.back.isConnected) {
    sw.back.focus({ preventScroll: true });
  }
  sw.back = null;
}

/// Apre la tavola del commutatore dei file aperti.
export function openTabSwitcher(options: TabSwitcherOptions = {}): void {
  if (sw.open) return;
  ensureOpenOrder();
  closeContextMenu();
  if (options.paneId && options.paneId !== layout.focus && layout.panes[options.paneId]) {
    focusPane(options.paneId);
  }
  const entries = openEntries();
  sw.open = true;
  sw.hold = options.hold === true;
  sw.mod = options.mod ?? "Control";
  sw.query = "";
  sw.back = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const host = document.createElement("div");
  host.className = "sw-veil";
  const card = document.createElement("div");
  card.className = "sw-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-label", t("finestra.switcher.title"));
  card.tabIndex = -1;

  const head = document.createElement("div");
  head.className = "sw-in";
  const searchIco = iconEl("search");
  if (searchIco) head.append(searchIco);
  const input = document.createElement("input");
  input.className = "sw-q";
  input.type = "text";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-controls", "sw-list");
  input.setAttribute("aria-autocomplete", "list");
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = t("finestra.switcher.placeholder");
  input.setAttribute("aria-label", t("finestra.switcher.placeholder"));
  const count = document.createElement("span");
  count.className = "sw-count";
  const escBtn = document.createElement("button");
  escBtn.type = "button";
  escBtn.className = "sw-esc";
  escBtn.tabIndex = -1;
  escBtn.setAttribute("aria-label", t("app.close"));
  escBtn.textContent = "Esc";
  head.append(input, count, escBtn);

  const cols = document.createElement("div");
  cols.className = "sw-cols";
  const listEl = document.createElement("div");
  listEl.className = "sw-list";
  listEl.id = "sw-list";
  listEl.tabIndex = -1;
  listEl.setAttribute("role", "listbox");
  listEl.setAttribute("aria-label", t("finestra.switcher.list_label"));
  const prev = document.createElement("aside");
  prev.className = "sw-prev";
  prev.setAttribute("aria-hidden", "true");
  cols.append(listEl, prev);

  const foot = document.createElement("div");
  foot.className = "sw-foot";

  card.append(head, cols, foot);
  host.append(card);
  sw.host = host;

  const total = entries.length;
  const startStep = options.step ?? 1;
  sw.index = total > 0 ? ((startStep % total) + total) % total : 0;

  (document.getElementById("app") ?? document.body).append(host);
  renderList();

  input.addEventListener("input", () => {
    sw.query = input.value;
    sw.index = 0;
    renderList();
  });
  escBtn.addEventListener("click", () => closeTabSwitcher(false));
  const second = options.second;
  if (second) {
    // In cattura: il doppio clic vale anche se la carta copre quel punto.
    host.addEventListener("click", (event) => {
      if (event.detail !== 2) return;
      const at = second.over.getBoundingClientRect();
      if (event.clientX < at.left || event.clientX > at.right || event.clientY < at.top || event.clientY > at.bottom) return;
      event.stopPropagation();
      event.preventDefault();
      closeTabSwitcher(false);
      second.run();
    }, { capture: true });
  }
  host.addEventListener("click", (event) => {
    if (event.target === host) {
      closeTabSwitcher(false);
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const xBtn = target?.closest(".sw-x");
    const row = target?.closest<HTMLElement>(".sw-row");
    if (xBtn && row) {
      closeEntryAt(Number(row.dataset.i));
      return;
    }
    if (row) {
      sw.index = Number(row.dataset.i);
      pickCurrent(event.ctrlKey || event.metaKey);
    }
  });
  card.addEventListener("pointerdown", () => {
    if (sw.hold) {
      sw.hold = false;
      paintSelection();
    }
  });
  host.addEventListener("pointermove", (event) => {
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>(".sw-row") : null;
    if (row && Number(row.dataset.i) !== sw.index) {
      sw.index = Number(row.dataset.i);
      paintSelection();
    }
  });

  focusSwitcher();
}

/// Gestisce `Ctrl+Tab` / `Ctrl+Shift+Tab`: tocco breve (< 170 ms) torna al file
/// precedente, tenere giù il modificatore apre la tavola.
export function triggerTabSwitcher(dir: 1 | -1, mod = "Control"): boolean {
  ensureOpenOrder();
  if (sw.open) {
    stepSelection(dir);
    return true;
  }
  const entries = openEntries();
  if (entries.length < 2) return false;
  if (sw.waitTimer !== null) {
    clearTimeout(sw.waitTimer);
    sw.waitTimer = null;
    openTabSwitcher({ hold: true, mod, step: sw.pendingDir + dir });
    return true;
  }
  sw.mod = mod;
  sw.pendingDir = dir;
  sw.waitTimer = setTimeout(() => {
    sw.waitTimer = null;
    openTabSwitcher({ hold: true, mod, step: sw.pendingDir });
  }, SW_TAP);
  return true;
}

/// Monta gli ascolti globali del commutatore (tastiera, rilascio modificatore,
/// perdita del fuoco della finestra).
export function mountTabSwitcher(lifetime: Lifetime): void {
  ensureOpenOrder();

  lifetime.listen(window, "keydown", (event) => {
    if (sw.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeTabSwitcher(false);
        return;
      }
      if (isTab(event) || (event.ctrlKey && event.code === "Tab")) {
        event.preventDefault();
        event.stopPropagation();
        // Il fuoco finito fuori dalla tavola torna dentro, e la scelta resta.
        if (!event.ctrlKey && !sw.host?.contains(document.activeElement)) focusSwitcher();
        else stepSelection(event.shiftKey ? -1 : 1);
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        stepSelection(event.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        pickCurrent(event.ctrlKey || event.metaKey);
        return;
      }
      if (event.key === "Delete" && (sw.hold || !sw.query)) {
        event.preventDefault();
        event.stopPropagation();
        closeEntryAt(sw.index);
      }
      return;
    }
    if (event.ctrlKey && !event.altKey && !event.metaKey && isTab(event)) {
      if (triggerTabSwitcher(event.shiftKey ? -1 : 1, "Control")) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
  }, { capture: true });

  lifetime.listen(window, "keyup", (event) => {
    if (event.key !== sw.mod) return;
    if (sw.waitTimer !== null) {
      clearTimeout(sw.waitTimer);
      sw.waitTimer = null;
      const entries = openEntries();
      if (entries.length >= 2) {
        const target = sw.pendingDir < 0 ? entries[entries.length - 1]! : entries[1]!;
        goToEntry(target, false);
      }
      return;
    }
    if (sw.open && sw.hold) pickCurrent(false);
  }, { capture: true });

  lifetime.listen(window, "blur", () => {
    if (sw.waitTimer !== null) {
      clearTimeout(sw.waitTimer);
      sw.waitTimer = null;
    }
    if (sw.open && sw.hold) closeTabSwitcher(false);
  });

  lifetime.add(() => closeTabSwitcher(false));
}
