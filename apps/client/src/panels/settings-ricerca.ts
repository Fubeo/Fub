// La ricerca della colonna delle impostazioni e il filtro delle scorciatoie,
// come nel simulatore (`.set-search` in cima a `.set-nav`, `.keys-filter` sotto
// la testata delle scorciatoie). Qui stanno lo stato dei filtri, i campi e il
// disegno della colonna con quello che solo il pannello sa; `settings.ts` li
// collega agli eventi e al corpo.
import type { SettingEntry } from "../host/contract";
import { keybindingKey, shortcutCommands } from "../ui/commands";
import { icon } from "../ui/icons";
import { plural, t } from "../i18n/strings";
import { isModified, searchTerms } from "./settings-model";
import { SETTINGS_PAGES } from "./settings-layout";
import { type NavRenderState, pageIdForEntry, renderSettingsNav } from "./settings-nav";
import { pageResetButton } from "./settings-page-reset";

// Due cose si cercano, le impostazioni e le scorciatoie, e ciascuna ha il suo
// filtro: cercare «tema» nella colonna non deve filtrare i tasti. Le righe
// portano già quel che serve (`data-search`, `data-modified`), così il filtro
// non tocca l'IPC.
export type FilterableTab = "settings" | "shortcuts";

export interface Filter {
  query: string;
  modified: boolean;
}

export const filters: Record<FilterableTab, Filter> = {
  settings: { query: "", modified: false },
  shortcuts: { query: "", modified: false },
};

export function resetFilterValues(): void {
  for (const filter of Object.values(filters)) {
    filter.query = "";
    filter.modified = false;
  }
}

/// La ricerca della colonna è scritta, o «Solo modificate» è acceso: il corpo
/// mostra i risultati di tutte le pagine, qualunque sia quella scelta.
export function settingsSearching(): boolean {
  return searchTerms(filters.settings.query).length > 0 || filters.settings.modified;
}

export interface SearchUi {
  searchEl: HTMLInputElement | null;
  searchClearEl: HTMLButtonElement | null;
  modifiedEl: HTMLButtonElement | null;
  modifiedCountEl: HTMLElement | null;
  /// Il filtro delle scorciatoie: un nodo solo per tutta la vita del pannello,
  /// che il disegno della pagina rimette sotto la testata. Così un ridisegno
  /// non gli toglie né il testo né il fuoco.
  keysFilter: { label: HTMLElement; input: HTMLInputElement } | null;
}

/// Facoltativi: una scocca ridotta (i banchi dei test) resta un pannello che
/// funziona, senza ricerca.
let ui: SearchUi = { searchEl: null, searchClearEl: null, modifiedEl: null, modifiedCountEl: null, keysFilter: null };

/// Il nome del tema montato, per la testata del primo gruppo della colonna.
let themeName: string | undefined;

let lastNav: { readonly tabsEl: HTMLElement; readonly state: Omit<NavRenderState, "themeName" | "searching"> } | null = null;

export function bindSearchUi(found: Omit<SearchUi, "keysFilter">): SearchUi {
  ui = { ...found, keysFilter: makeKeysFilter() };
  lastNav = null;
  themeName = undefined;
  return ui;
}

/// Il nome del tema arriva dopo (il catalogo si legge): la pagina non lo
/// aspetta, e la colonna si ridisegna quando cambia.
export function setThemeName(name: string | undefined): void {
  if (name === themeName) return;
  themeName = name;
  if (lastNav?.tabsEl.isConnected) drawNav(lastNav.tabsEl, lastNav.state);
}

export function focusSearch(): void {
  ui.searchEl?.focus();
}

export function focusKeysFilter(): void {
  ui.keysFilter?.input.focus();
}

/// I campi seguono i filtri: testo, «Azzera ricerca» solo su un campo scritto,
/// «Solo modificate» premuto o no, nomi e segnaposti nella lingua di adesso.
export function syncToolbar(): void {
  const filter = filters.settings;
  const { searchEl, searchClearEl, modifiedEl, keysFilter } = ui;
  if (searchEl) {
    if (searchEl.value !== filter.query) searchEl.value = filter.query;
    searchEl.setAttribute("aria-label", t("settings.search"));
    searchEl.placeholder = t("settings.search");
  }
  if (searchClearEl) searchClearEl.hidden = filter.query === "";
  modifiedEl?.setAttribute("aria-pressed", String(filter.modified));
  if (keysFilter) {
    const keys = keysFilter.input;
    if (keys.value !== filters.shortcuts.query) keys.value = filters.shortcuts.query;
    keys.setAttribute("aria-label", t("settings.shortcuts.filter"));
    keys.placeholder = t("settings.shortcuts.filter_placeholder");
  }
}

/// La colonna, con quello che sa solo il pannello: il nome del tema, se si sta
/// cercando, e il totale delle modificate sulla riga «Solo modificate».
export function drawNav(tabsEl: HTMLElement, state: Omit<NavRenderState, "themeName" | "searching">): void {
  lastNav = { tabsEl, state };
  renderSettingsNav(tabsEl, { ...state, themeName, searching: settingsSearching() });
  const { modifiedEl, modifiedCountEl } = ui;
  if (!modifiedCountEl) return;
  let total = 0;
  for (const count of state.modifiedCounts.values()) total += count;
  modifiedCountEl.textContent = total > 0 ? String(total) : "";
  modifiedCountEl.hidden = total === 0;
  if (total > 0) {
    const label = plural(total, "settings.nav.modified.one", "settings.nav.modified", { page: t("settings.filter.modified") });
    modifiedEl?.setAttribute("aria-label", label);
  } else modifiedEl?.removeAttribute("aria-label");
}

/// La testata della pagina prende «Ripristina gruppo» (se c'è qualcosa da
/// ripristinare) e, sulle scorciatoie, il loro filtro subito sotto.
export function dressPageHead(
  nodes: HTMLElement[],
  tab: string,
  all: readonly SettingEntry[],
  rows: readonly SettingEntry[],
): void {
  const head = nodes.find((node) => node.matches("[data-settings-page-head]"));
  if (!head) return;
  const keys = new Set(shortcutCommands().map((command) => keybindingKey(command.id)));
  const own = tab === "scorciatoie"
    ? all.filter((entry) => keys.has(entry.spec.key))
    : rows.filter((entry) => pageIdForEntry(entry) === tab);
  const changed = own.filter(isModified);
  const page = SETTINGS_PAGES.find((p) => p.id === tab);
  const reset = page ? pageResetButton(t(page.title), changed, own) : null;
  if (reset) head.querySelector(".settings-page-head-row")?.append(reset);
  if (tab === "scorciatoie" && ui.keysFilter) nodes.splice(nodes.indexOf(head) + 1, 0, ui.keysFilter.label);
}

function makeKeysFilter(): { label: HTMLElement; input: HTMLInputElement } {
  const label = document.createElement("label");
  label.className = "settings-search settings-search-wide";
  const glyph = document.createElement("span");
  glyph.className = "settings-search-icon";
  glyph.setAttribute("aria-hidden", "true");
  glyph.innerHTML = icon("search");
  const input = document.createElement("input");
  input.id = "settings-keys-filter";
  input.type = "search";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("aria-controls", "settings-body");
  label.append(glyph, input);
  return { label, input };
}
