// Il disegno di una pagina delle impostazioni (`piano/cornice-impostazioni`, T6):
// testata della pagina, sezioni dalla mappa (`SETTINGS_PAGES`), ricaduta per le
// voci fuori mappa, pagine speciali (`temi`, `scorciatoie`, `componenti`, `vault`,
// `info`) e ricerca su tutte le pagine.
import type { SettingEntry } from "../host/contract";
import { t } from "../i18n/strings";
import { state } from "../state/store";
import { CSS_SNIPPETS_KEY } from "../theme/snippets";
import { createPreviewPanel } from "../shells/scrittoio/preferences/anteprima/pannello";
import { renderComponents } from "./settings-components";
import { applyDependency } from "./settings-controls";
import { loadOwnListFields } from "./settings-fields";
import {
  FRAME_KEY,
  appendMotore,
  decorateFrame,
  groupReset,
  renderCssSnippets,
  renderFormRow,
  renderProfiles,
  renderThemeExtras,
} from "./settings-form";
import {
  SETTINGS_PAGES,
  fallbackPage,
  placeOf,
  type LayoutItem,
  type LayoutPage,
  type LayoutSection,
} from "./settings-layout";
import { isModified, matchesTerms, normalizeSearch, searchTerms, searchText } from "./settings-model";
import { DRAW_ENGINE_SETTING, motoreVisibile } from "./settings-motore";
import { pageById, pageIdForEntry } from "./settings-nav";
import { renderShortcuts } from "./settings-shortcuts";
import { renderThemeStrip } from "./settings-temi";
import { renderThemeLayers } from "./settings-temi-galleria";
import { themeCatalog } from "../theme/theme";
import { renderAbout, renderVault, row } from "./settings-vault";
import { openSubgroup, subgroupOrder } from "./settings-subgroups";
import {
  type FormSnapshot,
  formRows,
  formSnapshots,
  groupEntries,
  markModified,
  rowSignature,
  schemaOf,
  sectionBlock,
  selectTab,
} from "./settings";

/// La testata di una pagina: titolo e frase di presentazione (`.settings-page-head`).
export function renderPageHead(page: LayoutPage): HTMLElement {
  const head = document.createElement("header");
  head.className = "settings-page-head";
  head.dataset.settingsPageHead = page.id;

  // Titolo e «Ripristina gruppo» su una riga (`.settings-page-head-row`),
  // come `.set-head-t` del simulatore: il pulsante lo aggiunge il pannello,
  // che sa quali voci della pagina hanno un valore scelto.
  const line = document.createElement("div");
  line.className = "settings-page-head-row";
  const title = document.createElement("h3");
  title.className = "settings-page-title";
  title.textContent = t(page.title);
  line.append(title);
  head.append(line);

  if (page.lead) {
    const lead = document.createElement("p");
    lead.className = "settings-page-lead";
    lead.textContent = t(page.lead);
    head.append(lead);
  }
  return head;
}

/// Disegna una singola riga della mappa (o il blocco CSS snippets) e annota
/// lo snapshot per l'aggiornamento per riga.
async function renderMappedEntry(
  entry: SettingEntry,
  item: LayoutItem | undefined,
  snapshot: FormSnapshot,
): Promise<HTMLElement> {
  snapshot.rows.set(entry.spec.key, rowSignature(entry));
  if (entry.spec.key === CSS_SNIPPETS_KEY) {
    return renderCssSnippets(entry);
  }
  const el = renderFormRow(entry, item);
  if (entry.spec.key === FRAME_KEY) await decorateFrame(el, entry);
  return el;
}

/// Disegna una sezione dichiarata nella mappa (se almeno una voce esiste nel vault).
async function renderSection(
  section: LayoutSection,
  index: number,
  byKey: ReadonlyMap<string, SettingEntry>,
  allEntries: readonly SettingEntry[],
  snapshot: FormSnapshot,
  includeThemeExtras: boolean,
  pageTitle: string,
): Promise<HTMLElement | null> {
  if (section.custom === "profiles") {
    return renderProfiles(index);
  }
  if (section.custom === "layers") {
    const parts = sectionBlock(section.title ? t(section.title) : pageTitle, index, {
      hint: section.hint ? t(section.hint) : undefined,
    });
    parts.section.dataset.sectionId = section.id;
    renderThemeLayers(parts, allEntries, await themeCatalog().catch(() => []));
    return parts.section;
  }
  const present: Array<{ entry: SettingEntry; item?: LayoutItem }> = [];
  for (const item of section.items) {
    const entry = byKey.get(item.key);
    if (entry) present.push({ entry, item });
  }
  if (section.component === "fub.draw") {
    for (const entry of byKey.values()) {
      if (!placeOf(entry.spec.key) && entry.spec.key.startsWith("draw.")) {
        present.push({ entry });
      }
    }
  }
  const motore = section.component === "fub.draw"
    ? allEntries.find((e) => e.spec.key === DRAW_ENGINE_SETTING)
    : undefined;
  const conMotore = motore && motoreVisibile(state.vaultRoot) ? motore : null;

  const extras = includeThemeExtras && section.id === "installed"
    ? await renderThemeExtras(allEntries)
    : [];

  if (present.length === 0 && !conMotore && extras.length === 0) return null;

  const title = section.title ? t(section.title) : (conMotore?.spec.group || "");
  const hint = section.hint ? t(section.hint) : undefined;
  // Senza titolo suo, la sezione si chiama come la pagina: è il nome che
  // leggono l'indice, il lettore di schermo e la domanda di «Ripristina
  // gruppo», mai l'id della mappa.
  const name = title || pageTitle;
  const parts = sectionBlock(name, index, { hint });
  if (!title) {
    // Una sezione senza titolo non ha testata da leggere, ma «Ripristina
    // gruppo» deve restare raggiungibile: la testata si mostra solo quando
    // c'è qualcosa da ripristinare, col titolo nascosto (resta il nome
    // accessibile della sezione).
    parts.section.dataset.untitled = "";
    parts.head.querySelector<HTMLElement>(".settings-section-title")!.hidden = true;
  }
  parts.section.dataset.sectionId = section.id;
  if (section.lay === "togs") parts.section.classList.add("settings-section--togs");
  if (section.lay === "bare") parts.section.classList.add("settings-section--bare");
  if (section.component) parts.section.dataset.componentSection = section.component;

  const entries = present.map((p) => p.entry);
  const changed = entries.filter(isModified);
  markModified(parts, changed.length);
  const reset = groupReset({ title: name, rows: entries }, changed);
  if (reset) parts.head.append(reset);
  if (!title) parts.head.hidden = !reset;

  for (const { entry, item } of present) {
    const el = await renderMappedEntry(entry, item, snapshot);
    applyDependency(el, item, byKey);
    parts.body.append(el);
  }
  for (const block of extras) parts.body.append(block);
  if (conMotore) {
    await appendMotore(parts.body, conMotore);
  }
  return parts.section;
}

/// Disegna la pagina richiesta (speciale o di configurazione).
export async function renderPage(
  pageId: string,
  allEntries: readonly SettingEntry[],
): Promise<HTMLElement[]> {
  const page = pageById(pageId);
  if (!page) return [row("muted settings-note", t("settings.none"))];

  const nodes: HTMLElement[] = [renderPageHead(page)];

  if (page.id === "scorciatoie") {
    nodes.push(...(await renderShortcuts()));
    return nodes;
  }
  if (page.id === "info") {
    nodes.push(...(await renderAbout()));
    return nodes;
  }
  if (page.id === "vault") {
    nodes.push(...(await renderVault()));
    return nodes;
  }

  const entries = formRows(allEntries);
  await loadOwnListFields(entries);
  const byKey = new Map(entries.map((entry) => [entry.spec.key, entry]));
  const snapshot: FormSnapshot = { schema: schemaOf(entries), rows: new Map() };
  let sectionIndex = 0;

  if (page.id === "componenti") {
    nodes.push(...(await renderComponents()));
    // Sezioni dei componenti montati dalla mappa (es. `fub.draw`, `fub.search`, ecc.).
    for (const section of page.sections) {
      const rendered = await renderSection(section, sectionIndex, byKey, allEntries, snapshot, false, t(page.title));
      if (rendered) {
        sectionIndex++;
        nodes.push(rendered);
      }
    }
    formSnapshots.set(nodes, snapshot);
    return nodes;
  }

  // Pagine di configurazione (inclusa `temi`, che usa il catalogo di oggi fino a T11).
  const isThemes = page.id === "temi";
  if (page.strip) {
    nodes.push(await renderThemeStrip(() => selectTab("temi", false)));
  }
  if (page.scene) {
    // Tutte le voci, non solo quelle della pagina: una scena legge anche
    // valori di altre pagine (il passo delle animazioni, il nome per la firma).
    nodes.push(createPreviewPanel(page.scene, allEntries).element);
  }
  for (const section of page.sections) {
    const rendered = await renderSection(section, sectionIndex, byKey, allEntries, snapshot, isThemes, t(page.title));
    if (rendered) {
      sectionIndex++;
      nodes.push(rendered);
    }
  }

  // Voci fuori mappa che ricadono su questa pagina (`fallbackPage`).
  const unmapped = entries.filter(
    (entry) => !placeOf(entry.spec.key) && fallbackPage(entry.spec.key, entry.spec.group) === page.id,
  );
  if (unmapped.length > 0) {
    for (const group of groupEntries(unmapped)) {
      const parts = sectionBlock(group.title, sectionIndex++);
      const changed = group.rows.filter(isModified);
      markModified(parts, changed.length);
      const reset = groupReset(group, changed);
      if (reset) parts.head.append(reset);
      for (const entry of subgroupOrder(group.rows)) {
        openSubgroup(parts.body, parts.section.id, entry.spec.subgroup);
        parts.body.append(await renderMappedEntry(entry, undefined, snapshot));
      }
      nodes.push(parts.section);
    }
  }

  if (nodes.length === 1) {
    nodes.push(row("muted settings-note", t("settings.none")));
  }
  formSnapshots.set(nodes, snapshot);
  return nodes;
}

export interface CrossPageSearchResult {
  readonly nodes: HTMLElement[];
  readonly matchesByPage: Map<string, number>;
  readonly total: number;
}

/// Ricerca (o filtro «Solo modificate») su tutte le pagine delle impostazioni:
/// sincrono sui dati già letti, raggruppa i risultati per pagina e restituisce
/// il conteggio per ciascuna pagina.
export function renderCrossPageSearch(
  allEntries: readonly SettingEntry[],
  query: string,
  modifiedOnly: boolean,
  pinnedRow: string | null,
  onClear: () => void,
  onGoToPage: (pageId: string) => void,
): CrossPageSearchResult {
  const entries = formRows(allEntries);
  const terms = searchTerms(query);
  const snapshot: FormSnapshot = { schema: schemaOf(entries), rows: new Map() };

  const matchedByPage = new Map<string, SettingEntry[]>();
  const matchesByPage = new Map<string, number>();
  let total = 0;

  for (const entry of entries) {
    const isPinned = pinnedRow !== null && entry.spec.key === pinnedRow;
    if (!isPinned) {
      if (modifiedOnly && !isModified(entry)) continue;
      const place = placeOf(entry.spec.key);
      const pageId = pageIdForEntry(entry);
      const page = pageById(pageId);
      const haystack = normalizeSearch([
        searchText(entry),
        page ? t(page.title) : "",
        place?.section.title ? t(place.section.title) : "",
      ].join(" "));
      if (terms.length > 0 && !matchesTerms(haystack, terms)) continue;
    }

    const pageId = pageIdForEntry(entry);
    const list = matchedByPage.get(pageId);
    if (list) list.push(entry);
    else matchedByPage.set(pageId, [entry]);
    matchesByPage.set(pageId, (matchesByPage.get(pageId) ?? 0) + 1);
    total++;
  }

  const nodes: HTMLElement[] = [];
  if (total === 0) {
    const empty = document.createElement("div");
    empty.className = "settings-empty";
    const trimmed = query.trim();
    empty.append(
      row(
        "settings-empty-text",
        trimmed ? t("settings.search.none", { query: trimmed }) : t("settings.search.none_modified"),
      ),
    );
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "settings-btn";
    clear.textContent = t("settings.search.clear");
    clear.addEventListener("click", onClear);
    empty.append(clear);
    nodes.push(empty);
    return { nodes, matchesByPage, total: 0 };
  }

  // Mappa su tutte le voci ricevute, così una riga trovata vede anche il genitore fuori ricerca.
  const byKey = new Map(allEntries.map((entry) => [entry.spec.key, entry]));
  let sectionIndex = 0;
  for (const page of SETTINGS_PAGES) {
    const list = matchedByPage.get(page.id);
    if (!list || list.length === 0) continue;
    const parts = sectionBlock(t(page.title), sectionIndex++);
    parts.section.dataset.searchPage = page.id;

    const go = document.createElement("button");
    go.type = "button";
    go.className = "link-button settings-from";
    go.textContent = t(page.title);
    go.addEventListener("click", () => onGoToPage(page.id));
    parts.head.append(go);

    for (const entry of list) {
      const place = placeOf(entry.spec.key);
      snapshot.rows.set(entry.spec.key, rowSignature(entry));
      const el = entry.spec.key === CSS_SNIPPETS_KEY ? renderCssSnippets(entry) : renderFormRow(entry, place?.item);
      applyDependency(el, place?.item, byKey);
      parts.body.append(el);
    }
    nodes.push(parts.section);
  }

  formSnapshots.set(nodes, snapshot);
  return { nodes, matchesByPage, total };
}
