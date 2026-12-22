// La colonna di navigazione delle impostazioni (`piano/cornice-impostazioni`, T6):
// quattro gruppi (`SETTINGS_GROUPS`) e le pagine della mappa (`SETTINGS_PAGES`),
// con il conto delle voci modificate e i contrassegni durante la ricerca.
import type { SettingEntry } from "../host/contract";
import { plural, t } from "../i18n/strings";
import { createGlider, type Glider } from "../moto/glider";
import { SPRINGS } from "../moto/spring";
import { iconEl } from "../ui/icons";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import {
  SETTINGS_GROUPS,
  SETTINGS_PAGES,
  fallbackPage,
  placeOf,
  type LayoutPage,
} from "./settings-layout";
import { isModified } from "./settings-model";

/// Le pagine speciali: restano sempre nella colonna anche se il vault non ha
/// voci di configurazione per loro.
export const SPECIAL_PAGES = new Set(["temi", "scorciatoie", "componenti", "vault", "info"]);

const PAGE_BY_ID = new Map<string, LayoutPage>(SETTINGS_PAGES.map((p) => [p.id, p]));

/// Vecchi nomi delle cinque schede (prima di T6), tradotti negli id nuovi
/// così chi chiama `openSettingsTab` o un link vecchio continua ad arrivare
/// nella pagina giusta.
const LEGACY_PAGE_ALIAS: Readonly<Record<string, string>> = {
  settings: "generali",
  components: "componenti",
  shortcuts: "scorciatoie",
  about: "info",
  vault: "vault",
};

/// Normalizza un id di pagina (nuovo o legacy) su un id presente in `SETTINGS_PAGES`.
export function resolvePageId(raw: string): string {
  if (PAGE_BY_ID.has(raw)) return raw;
  const alias = LEGACY_PAGE_ALIAS[raw];
  if (alias && PAGE_BY_ID.has(alias)) return alias;
  return SETTINGS_PAGES[0]?.id ?? "temi";
}

export function pageById(id: string): LayoutPage | undefined {
  return PAGE_BY_ID.get(resolvePageId(id));
}

/// Quale pagina ospita una riga di configurazione (dalla mappa o per ricaduta).
export function pageIdForEntry(entry: SettingEntry): string {
  const place = placeOf(entry.spec.key);
  if (place) return place.page.id;
  return fallbackPage(entry.spec.key, entry.spec.group);
}

/// Raggruppa le righe di configurazione per id di pagina.
export function entriesByPage(entries: readonly SettingEntry[]): Map<string, SettingEntry[]> {
  const map = new Map<string, SettingEntry[]>();
  for (const entry of entries) {
    const id = pageIdForEntry(entry);
    const list = map.get(id);
    if (list) list.push(entry);
    else map.set(id, [entry]);
  }
  return map;
}

/// Le pagine visibili nella colonna: tutte le pagine speciali, più quelle che
/// hanno almeno una riga (o una sezione custom) presente in questo vault.
export function visiblePages(entries: readonly SettingEntry[]): Set<string> {
  const byPage = entriesByPage(entries);
  const visible = new Set<string>();
  for (const page of SETTINGS_PAGES) {
    if (SPECIAL_PAGES.has(page.id)) {
      visible.add(page.id);
      continue;
    }
    const list = byPage.get(page.id);
    if ((list && list.length > 0) || page.sections.some((s) => s.custom !== undefined)) {
      visible.add(page.id);
    }
  }
  return visible;
}

/// Quante voci modificate ha ciascuna pagina.
export function modifiedCountsByPage(entries: readonly SettingEntry[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    if (!isModified(entry)) continue;
    const id = pageIdForEntry(entry);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export interface NavRenderState {
  readonly currentPage: string;
  readonly visible: ReadonlySet<string>;
  readonly modifiedCounts: ReadonlyMap<string, number>;
  readonly searchMatches?: ReadonlyMap<string, number> | null;
  /// Il nome del tema montato: il primo gruppo si chiama «Tema · <nome>»,
  /// come nel simulatore, perché quelle pagine regolano lui.
  readonly themeName?: string;
  /// Una ricerca o «Solo modificate» occupa il corpo: nessuna pagina è il
  /// posto dove si è, e la guida si spegne.
  readonly searching?: boolean;
}

function groupTitle(group: (typeof SETTINGS_GROUPS)[number], themeName: string | undefined): string {
  const title = t(group.title);
  return group.id === "tema" && themeName ? `${title} · ${themeName}` : title;
}

const navGliders = new WeakMap<HTMLElement, { readonly glider: Glider; readonly life: Lifetime }>();

/// Smonta la guida della colonna di navigazione delle impostazioni.
export function disposeSettingsNav(tabsEl: HTMLElement): void {
  const entry = navGliders.get(tabsEl);
  if (!entry) return;
  entry.glider.dispose();
  entry.life.close();
  navGliders.delete(tabsEl);
}

/// Costruisce o aggiorna la colonna di navigazione dentro `tabsEl`.
/// Mantiene i bottoni stabili quando esistono già, così il fuoco da tastiera
/// non cade quando cambiano solo i contatori o la selezione.
export function renderSettingsNav(tabsEl: HTMLElement, nav: NavRenderState): void {
  const existing = tabsEl.querySelector<HTMLElement>(".settings-tab-group");
  if (!existing) {
    disposeSettingsNav(tabsEl);
    const glide = document.createElement("i");
    glide.className = "sel-glide sel-glide--small settings-tab-glide";
    glide.setAttribute("aria-hidden", "true");
    const groups: HTMLElement[] = [glide];
    for (const group of SETTINGS_GROUPS) {
      const box = document.createElement("div");
      box.className = "settings-tab-group";
      box.dataset.group = group.id;

      const title = document.createElement("div");
      title.className = "settings-tab-group-title";
      title.textContent = groupTitle(group, nav.themeName);
      box.append(title);

      for (const pageId of group.pages) {
        const page = PAGE_BY_ID.get(pageId);
        if (!page) continue;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "settings-tab";
        btn.dataset.settingsPage = page.id;
        btn.dataset.tab = page.id;
        btn.setAttribute("role", "tab");
        btn.id = `settings-tab-${page.id}`;
        btn.setAttribute("aria-controls", "settings-body");

        const ico = document.createElement("span");
        ico.className = "settings-tab-icon";
        ico.setAttribute("aria-hidden", "true");
        const svg = iconEl(page.icon);
        if (svg) ico.append(svg);

        const label = document.createElement("span");
        label.className = "settings-tab-label";
        label.textContent = t(page.title);

        const count = document.createElement("span");
        count.className = "settings-tab-count";
        count.hidden = true;

        btn.append(ico, label, count);
        box.append(btn);
      }
      groups.push(box);
    }
    tabsEl.replaceChildren(...groups);
    const life = openLifetime();
    const glider = createGlider(tabsEl, glide, { spring: SPRINGS.soft, lifetime: life, bar: true });
    navGliders.set(tabsEl, { glider, life });
  }

  // Aggiorna testi (cambio lingua), visibilità, selezione e contatori.
  for (const group of SETTINGS_GROUPS) {
    const box = tabsEl.querySelector<HTMLElement>(`.settings-tab-group[data-group="${group.id}"]`);
    if (!box) continue;
    const titleEl = box.querySelector<HTMLElement>(".settings-tab-group-title");
    if (titleEl) {
      const nextTitle = groupTitle(group, nav.themeName);
      if (titleEl.textContent !== nextTitle) titleEl.textContent = nextTitle;
    }
    let anyVisible = false;
    for (const pageId of group.pages) {
      const page = PAGE_BY_ID.get(pageId);
      const btn = box.querySelector<HTMLButtonElement>(`button[data-settings-page="${pageId}"]`);
      if (!page || !btn) continue;
      const labelEl = btn.querySelector<HTMLElement>(".settings-tab-label");
      if (labelEl) {
        const nextLabel = t(page.title);
        if (labelEl.textContent !== nextLabel) labelEl.textContent = nextLabel;
      }
      const isShown = nav.visible.has(pageId);
      btn.hidden = !isShown;
      if (isShown) anyVisible = true;

      const selected = pageId === nav.currentPage;
      btn.setAttribute("aria-selected", String(selected));
      btn.toggleAttribute("data-current", selected && !nav.searching);
      btn.tabIndex = selected ? 0 : -1;

      const countEl = btn.querySelector<HTMLElement>(".settings-tab-count");
      if (countEl) {
        // Il numero accanto al nome non si legge col nome («Temi3»): il nome
        // accessibile lo dice per esteso, come `aria-label` del simulatore.
        const name = t(page.title);
        if (nav.searchMatches) {
          const hits = nav.searchMatches.get(pageId) ?? 0;
          countEl.textContent = hits > 0 ? String(hits) : "";
          countEl.hidden = hits === 0;
          btn.toggleAttribute("data-search-hit", hits > 0);
          if (hits > 0) btn.setAttribute("aria-label", plural(hits, "settings.nav.hits.one", "settings.nav.hits", { page: name }));
          else btn.removeAttribute("aria-label");
        } else {
          const mod = nav.modifiedCounts.get(pageId) ?? 0;
          countEl.textContent = mod > 0 ? String(mod) : "";
          countEl.hidden = mod === 0;
          btn.removeAttribute("data-search-hit");
          if (mod > 0) btn.setAttribute("aria-label", plural(mod, "settings.nav.modified.one", "settings.nav.modified", { page: name }));
          else btn.removeAttribute("aria-label");
        }
      }
    }
    box.hidden = !anyVisible;
  }

  const activeBtn = nav.searching
    ? null
    : tabsEl.querySelector<HTMLButtonElement>('button.settings-tab[aria-selected="true"]:not([hidden])');
  navGliders.get(tabsEl)?.glider.to(activeBtn);
}

/// Tutti i bottoni pagina visibili dentro la colonna, nell'ordine di lettura.
export function visibleNavButtons(tabsEl: HTMLElement): HTMLButtonElement[] {
  return [...tabsEl.querySelectorAll<HTMLButtonElement>("button[data-settings-page]")].filter(
    (btn) => !btn.hidden && !btn.closest<HTMLElement>(".settings-tab-group")?.hidden,
  );
}
