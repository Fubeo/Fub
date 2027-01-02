// **Il pannello delle impostazioni** (§11.1): il posto che questa shell non
// aveva, e che `ui/views.ts` dichiarava mancante da tre sedute
// («questa shell non ha ancora un pannello di impostazioni (§11.1)»).
//
// # Il form lo genera la shell, e lo schema lo dichiara chi lo possiede
//
// Nessun id cablato qui dentro: si chiede al canale dati com'è configurato
// questo vault (`impostazioni()`, `IndexQuery::Settings`) e si disegna ciò che
// torna — chiave, etichetta, prosa, gruppo, specie e sourceLabel. Un'impostazione
// di un plugin comparirà da sola, come una view dichiarata, e senza che il
// plugin scriva una riga di UI.
//
// È la stessa divisione delle view (decisione 0016) applicata alla
// configurazione, e va nell'altro verso: là il provider manda un albero e la
// shell lo disegna, qui il provider dichiara uno **schema** e la shell disegna i
// campi. La ragione è che di uno schema hanno bisogno in tre — questo pannello,
// una CLI (27.1) e un centro di comando (22.4) — e un albero `UiNode` sarebbe
// la UI di uno solo.
//
// # Come si rappresenta, e come si legge
//
// Quale controllo, con che passo, cosa dire del predefinito e cosa trova una
// ricerca lo decide `settings-model.ts`, senza DOM: il controllo nasce dalla
// forma del dato e non dalla chiave. Qui si disegna: una finestra con le schede
// a sinistra e, sotto, l'indice delle sezioni della scheda; in alto la ricerca,
// che non ridisegna ma nasconde; al centro un gruppo per sezione, le righe in
// una scheda. Scorre solo il corpo, così la chiusura e la scheda corrente
// restano sempre in vista.
//
// # Perché di qui si può cambiare tutto
//
// `SettingSpec.program_writable` non riguarda questo pannello: da qui passa la
// **persona davanti allo schermo**, e la scrittura va a `api.setSetting`, che è
// il comando IPC dell'utente. Quel flag riguarda `settings.set`, i plugin e le
// macro — il residuo della decisione 0010, chiuso per chiave. Se fossero la
// stessa strada, o l'utente non potrebbe cambiare le proprie impostazioni di
// privacy, o un plugin potrebbe.
//
// # In più file
//
// Qui restano lo stato del pannello, l'apertura, il disegno delle schede, i
// filtri e le scritture. Le parti stanno accanto: `settings-form.ts` (il
// modulo, i profili, il catalogo dei temi), `settings-fields.ts` (una riga e i
// suoi campi), `settings-shortcuts.ts`, `settings-components.ts` e
// `settings-vault.ts` (le altre schede). Le esportazioni in più di questo
// modulo servono a quelle parti, non al resto della shell; nessuna parte
// assegna lo stato di qui, e nessuna lo legge al caricamento.

import { Race } from "../ui/race";
import {
  focusSnapshot as takeFocusSnapshot,
  isReplacingBody,
  isRestoringDrafts,
  noteSavedValues as applySavedValues,
  rememberSavedValues,
  restoreDrafts as applyDrafts,
  restoreFocus as applyFocusSnapshot,
  setReplacingBody,
  type Draft,
  type FocusSnapshot,
} from "./settings-drafts";
import { settings } from "../host/query";
import type { SettingEntry } from "../host/contract";
import type { OpenOutcome } from "../state/vault-session";
import { onEvent } from "../state/kernel";
import { on } from "../state/store";
import { $ } from "../ui/dom";
import { trapFocus } from "../ui/a11y";
import { keybindingKey, registerComponentRow, registerSettingRow, shortcutCommands } from "../ui/commands";
import { isPermissionKey } from "../ui/permissions";
import { errorText } from "../host/errors";
import { onLanguage, plural, t } from "../i18n/strings";
import { cancelThemePreview } from "../theme/theme";
import { mountComponentsPage, type ComponentsPage } from "./components-page";
import { enterSurface, exitSurface } from "../ui/motion";
import { icon } from "../ui/icons";
import { mountUpdateCheck, type UpdateChecker } from "./about";
import { reducedMotion } from "../theme/reduced-motion";
import { cancelCssSnippetsPreview } from "../theme/snippets";
import { openLifetime, type Lifetime, type Teardown } from "../ui/lifetime";
import { isModified, matchesTerms, searchTerms } from "./settings-model";
import { dimenticaTastiDisegno } from "./settings-disegno";
import { dimenticaMotore } from "./settings-motore";
import { openDetails } from "./settings-components";
import { row } from "./settings-vault";
import {
  MANAGED_ELSEWHERE,
  WHOLE_FORM_KEYS,
  groupReset,
  renderFormRow,
} from "./settings-form";
import { SETTINGS_PAGES, placeOf } from "./settings-layout";
import {
  disposeSettingsNav,
  modifiedCountsByPage,
  pageIdForEntry,
  resolvePageId,
  visibleNavButtons,
  visiblePages,
} from "./settings-nav";
import { renderCrossPageSearch, renderPage } from "./settings-page";
import {
  bindSearchUi,
  dressPageHead,
  drawNav,
  filters,
  focusKeysFilter,
  focusSearch,
  resetFilterValues,
  setThemeName,
  settingsSearching,
  syncToolbar,
} from "./settings-ricerca";
import { useSettingsIcons } from "./settings-icons";
import { activeThemeName } from "./settings-temi";
import { sectionsOf } from "./settings-sections";
import { createSegments, type Segments } from "./settings-segm";
import { mountHeldFields, type HeldFields } from "./settings-held";
import { bindWrites, blockedRows, dropWrites, forgetRowError, pendingRows, refuseRow, rowErrorNode, rowErrors, rowPending, write, writeRow } from "./settings-writes";
import { hideEmptySubgroups } from "./settings-subgroups";
import { applyDependency } from "./settings-controls";
import { loadOwnListFields, renderRow } from "./settings-fields";
import { followSystem, paintFigures } from "../shells/scrittoio/preferences/anteprima/figure";
import { bindPreview, previewIn, replaceBody } from "../shells/scrittoio/preferences/anteprima/pannello";
import {
  markModified,
  mountSettingsShellTab,
  sectionBlock,
  type SectionParts,
  type SettingsShellTabBridge,
  type SettingsShellTabHandle,
} from "./settings-tab";
export { markModified, sectionBlock, type SectionParts };

/// Le righe risolte per chiave: è ciò con cui una scheda ritrova il valore di
/// una chiave che ha composto invece di leggerla da un elenco.
export type EntryMap = Map<string, SettingEntry>;

/// Un gruppo del form: l'intestazione e le sue righe, nell'ordine dichiarato.
export interface Group {
  title: string;
  rows: SettingEntry[];
}

/// Le righe raggruppate come le disegna il pannello.
///
/// È una funzione pura e sta qui in cima perché è **la sola regola** di questo
/// modulo — il resto è DOM. I gruppi escono nell'ordine di prima apparizione e
/// non in ordine alfabetico: chi dichiara le proprie impostazioni le scrive
/// nell'ordine in cui vanno lette, e riordinarle vorrebbe dire mettere
/// «Avanzate» prima di «Generali» perché comincia per A. Le righe senza gruppo
/// vanno **in fondo**, sotto un'intestazione loro: in mezzo, sembrerebbero del
/// gruppo precedente.
export function groupEntries(entries: SettingEntry[]): Group[] {
  const groups: Group[] = [];
  const others: SettingEntry[] = [];
  for (const entry of entries) {
    if (entry.spec.group === "") {
      others.push(entry);
      continue;
    }
    const existing = groups.find((g) => g.title === entry.spec.group);
    if (existing) existing.rows.push(entry);
    else groups.push({ title: entry.spec.group, rows: [entry] });
  }
  if (others.length > 0) groups.push({ title: t("settings.group.other"), rows: others });
  return groups;
}

/// Cosa dire sotto una riga a proposito di **dove** vive il suo valore.
///
/// È l'informazione che un utente non ha modo di dedurre e che decide se quel
/// che sta per cambiare viaggerà col vault: senza, un'impostazione di macchina e
/// una del vault si toccano allo stesso modo e si comportano diversamente su
/// un'altra macchina. A schermo la dice una pastiglia breve; questa frase intera
/// è ciò che il lettore di schermo sente arrivando sul campo.
export function sourceLabel(entry: SettingEntry): string {
  const where = t(entry.spec.scope === "machine" ? "settings.scope.machine" : "settings.scope.vault");
  switch (entry.source) {
    case "default":
      return t("settings.source.default", { "dove": where });
    case "machine":
      return t("settings.source.machine");
    case "vault":
      return t("settings.source.vault");
  }
}

/// Gli elementi, presi **al montaggio** e non all'import: un modulo che tocca
/// il DOM appena viene importato è un modulo che non si può provare senza una
/// pagina, ed è la ragione per cui le due regole di qui sopra stanno in cima e
/// pure.
export let panelEl: HTMLElement;

let bodyEl: HTMLElement;

let tabsEl: HTMLElement;

/// Chi scorre: il contenitore del corpo nella scocca vera, il corpo stesso in
/// una scocca ridotta (i banchi dei test montano solo schede e corpo).
let scrollEl: HTMLElement;

/// Il conto dei risultati, letto dal lettore di schermo; ricerca e filtri
/// stanno in `settings-ricerca.ts`.
let countEl: HTMLElement | null = null;

function optional<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/// Le due cose che questo pannello sa **far fare al resto della shell**, e che
/// non sa fare da sé.
///
/// Sono passate e non importate perché la strada giusta esiste già e sta in
/// `main.ts`: aprire un vault è una dozzina di passi in ordine, e rifarli qui
/// sarebbe una seconda idea di cosa vuol dire aprire. Importarli darebbe un
/// ciclo (`main` monta questo pannello), quindi arrivano dal montaggio.
export interface Hooks {
  /// Apre un vault e ricostruisce la shell attorno, come farebbe il selettore
  /// di cartella. Dice com'è finita: un'altra scelta può averla superata.
  openVault(root: string): Promise<OpenOutcome>;
  /// Riscopre view e comandi. Serve dopo aver acceso o spento un componente:
  /// `set_plugin_enabled` monta e smonta **subito** lato host, ma la scoperta
  /// gira solo all'apertura del vault — senza questa chiamata le view di un
  /// plugin spento resterebbero appese nella sidebar, e quelle di uno appena
  /// acceso non comparirebbero fino al riavvio.
  reloadProvider(): Promise<void>;
}

export interface MountSettingsOptions {
  readonly shellTab?: SettingsShellTabBridge;
}

export let settingsHooks: Hooks;

/// L'id della pagina corrente (da `SETTINGS_PAGES` in `settings-layout.ts`).
type SettingsTab = string;

const DEFAULT_PAGE: SettingsTab = SETTINGS_PAGES[0]?.id ?? "temi";

export let tab: SettingsTab = DEFAULT_PAGE;

/// Ultime impostazioni lette dall'host: la ricerca tra pagine le riusa senza
/// rifare IPC a ogni tasto.
export let lastEntries: SettingEntry[] = [];

/// Conteggio delle corrispondenze per pagina durante una ricerca attiva.
let searchMatches: Map<string, number> | null = null;

/// La scheda dell'ultimo disegno: cambiarla riporta lo scroll in cima, un
/// ridisegno della stessa lo conserva.
let renderedTab: SettingsTab | null = null;


const settingsTabsId = "settings-body";

function tabButtons(): HTMLButtonElement[] {
  return visibleNavButtons(tabsEl);
}

/// La scheda successiva per un tasto. Le schede stanno in colonna, quindi su e
/// giù sono le frecce che si provano per prime; destra e sinistra restano per
/// chi le usa da una fila (la finestra stretta le dispone così).
function moveTab(current: number, key: string, count: number): number | null {
  if (count < 1) return null;
  if (key === "ArrowLeft" || key === "ArrowUp") return (current - 1 + count) % count;
  if (key === "ArrowRight" || key === "ArrowDown") return (current + 1) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export { installRadioGroup, settleRadioGroup } from "./settings-radio";

export function selectTab(next: SettingsTab, focus: boolean): void {
  const target = resolvePageId(next);
  const owner = settingsLifetime;
  void changeTab(target).then(() => {
    if (!focus || owner?.closed || owner !== settingsLifetime) return;
    tabButtons().find((button) => button.dataset.settingsPage === target)?.focus();
  });
}

/// Passa alla pagina `next` e la disegna: lascia l'anteprima del tema se si
/// esce dalla pagina Temi, e la riga tenuta in vista non vale più.
function changeTab(next: SettingsTab): Promise<void> {
  const target = resolvePageId(next);
  if (tab === "temi" && target !== "temi") {
    void cancelThemePreview();
    cancelCssSnippetsPreview();
  }
  tab = target;
  pinnedRow = null;
  componentsGeneration++;
  syncToolbar();
  return render();
}

/// Evidenzia per 1400 ms la riga appena raggiunta (`data-flash`).
function flashRow(item: HTMLElement): void {
  item.dataset.flash = "true";
  const owner = settingsLifetime;
  const timer = setTimeout(() => {
    delete item.dataset.flash;
  }, 1400);
  owner?.add(() => clearTimeout(timer));
}

/// **Apre le Impostazioni su una voce** (`files.attachment-folder` per
/// «Cambia cartella» della lavagna): le apre come `#open-settings`, sceglie la
/// pagina dove la voce sta, la tiene in vista anche sotto un filtro
/// (`pinnedRow`), la scorre in vista, la evidenzia (`data-flash`) e dà il fuoco
/// al suo campo. Una chiave che il vault non ha apre le Impostazioni e basta.
export async function revealSetting(key: string): Promise<void> {
  const owner = settingsLifetime;
  if (!owner || owner.closed) return;
  const entries = await settings().catch((): SettingEntry[] => []);
  if (owner.closed || owner !== settingsLifetime) return;
  const entry = entries.find((e) => e.spec.key === key);
  const where = entry ? tabOfSetting(key, entry) : null;
  if (where !== null && where !== "scorciatoie" && (filters.settings.query !== "" || filters.settings.modified)) {
    filters.settings.query = "";
    filters.settings.modified = false;
    searchMatches = null;
    syncToolbar();
  }
  if (!settingsOpen()) {
    if (where !== null && where !== tab) {
      tab = where;
      componentsGeneration++;
    }
    if (where !== null) pinnedRow = key;
    await open();
  } else {
    if (shellTabHandle) await shellTabHandle.open();
    if (where !== null) await changeTab(where);
  }
  if (where === null || owner.closed || owner !== settingsLifetime || tab !== where) return;
  pinnedRow = key;
  applyFilter();
  const item = bodyEl.querySelector<HTMLElement>(`[data-setting-key="${CSS.escape(key)}"]`);
  if (!item) return;
  const details = item.closest("details");
  if (details) details.open = true;
  item.scrollIntoView?.({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
  flashRow(item);
  const field = item.querySelector<HTMLElement>(`[id="setting-${CSS.escape(key)}"]`)
    ?? item.querySelector<HTMLElement>("input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])");
  field?.focus({ preventScroll: true });
}

/// La pagina che disegna la voce `key`: i permessi stanno coi componenti, le
/// scorciatoie nella loro pagina, il resto secondo la mappa (`settings-layout.ts`).
function tabOfSetting(key: string, entry?: SettingEntry): SettingsTab {
  if (isPermissionKey(key)) return "componenti";
  if (shortcutCommands().some((command) => keybindingKey(command.id) === key)) return "scorciatoie";
  if (entry) return pageIdForEntry(entry);
  return placeOf(key)?.page.id ?? "generali";
}

/// Apre le impostazioni sulla riga del componente `id` nella pagina
/// «Componenti» (la porta `showComponent`, per «Accendi…» del disegno).
async function openComponentRow(id: string): Promise<void> {
  const owner = settingsLifetime;
  if (!owner || owner.closed) return;
  if (settingsOpen()) {
    if (tab !== "componenti") await changeTab("componenti");
    else if (shellTabHandle) await shellTabHandle.open();
  } else {
    if (tab !== "componenti") {
      tab = "componenti";
      pinnedRow = null;
      componentsGeneration++;
      syncToolbar();
    }
    await open();
  }
  if (owner.closed || owner !== settingsLifetime || !settingsOpen() || tab !== "componenti") return;
  await componentsPage.focusRow(id);
}

export function mountSettings(nextHooks: Hooks, parent?: Lifetime, options: MountSettingsOptions = {}): Teardown {
  mountedTeardown?.();
  const lifetime = openLifetime();
  const teardown = () => lifetime.close();
  mountedTeardown = teardown;
  if (parent?.closed) {
    lifetime.close();
    return teardown;
  }
  parent?.add(teardown);
  settingsLifetime = lifetime;
  segments = createSegments(lifetime);
  updateChecker = mountUpdateCheck(lifetime, () => {
    if (tab === "info") void render();
  });

  tab = DEFAULT_PAGE;
  renderedTab = null;
  renderedForm = null;
  lastEntries = [];
  searchMatches = null;
  resetFilters();
  settingsHooks = nextHooks;
  panelEl = $("#settings-panel");
  bodyEl = $("#settings-body");
  tabsEl = $("#settings-tabs");
  scrollEl = optional("settings-scroll") ?? bodyEl;
  const { searchEl, searchClearEl, modifiedEl, keysFilter } = bindSearchUi({
    searchEl: optional<HTMLInputElement>("settings-search"),
    searchClearEl: optional<HTMLButtonElement>("settings-search-clear"),
    modifiedEl: optional<HTMLButtonElement>("settings-modified"),
    modifiedCountEl: optional("settings-modified-count"),
  });
  lifetime.add(useSettingsIcons());
  countEl = optional("settings-count");
  tabsEl.setAttribute("role", "tablist");
  // La guida della colonna ascolta la finestra: se ne va col pannello.
  const navEl = tabsEl;
  lifetime.add(() => disposeSettingsNav(navEl));
  bodyEl.setAttribute("role", "tabpanel");
  bodyEl.id = settingsTabsId;
  const closeButton = $("#settings-close");
  if (closeButton.childElementCount === 0 && closeButton.textContent?.trim() === "") {
    closeButton.innerHTML = icon("close");
  }
  const searchIcon = optional("settings-search-icon");
  if (searchIcon) searchIcon.innerHTML = icon("search");
  if (searchClearEl && searchClearEl.childElementCount === 0) searchClearEl.innerHTML = icon("close");
  const modifiedIcon = optional("settings-modified-icon");
  if (modifiedIcon) modifiedIcon.innerHTML = icon("impostazioni-modificate");
  lifetime.listen($("#open-settings"), "click", () => void open());
  lifetime.listen(closeButton, "click", () => close());
  drawNav(tabsEl, {
    currentPage: tab,
    visible: new Set(SETTINGS_PAGES.map((p) => p.id)),
    modifiedCounts: new Map(),
    searchMatches: null,
  });
  lifetime.listen(tabsEl, "click", (event) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>("button[data-settings-page]");
    const value = button?.dataset.settingsPage;
    if (value) selectTab(value, true);
  });
  lifetime.listen(tabsEl, "keydown", (event) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>("button[data-settings-page]");
    if (!button) return;
    const buttons = tabButtons();
    const index = buttons.indexOf(button);
    const next = moveTab(index, event.key, buttons.length);
    if (next === null) return;
    event.preventDefault();
    const nextTab = buttons[next]?.dataset.settingsPage;
    if (nextTab) selectTab(nextTab, true);
  });
  const selectedTab = tabButtons().find((button) => button.dataset.settingsPage === tab);
  if (selectedTab) bodyEl.setAttribute("aria-labelledby", selectedTab.id);
  if (searchEl) {
    const field = searchEl;
    lifetime.listen(field, "input", () => {
      pinnedRow = null;
      filters.settings.query = field.value;
      scrollEl.scrollTop = 0;
      syncToolbar();
      void applyCrossPageFilter();
    });
    // Escape su una ricerca scritta la azzera e basta: non chiude il pannello.
    lifetime.listen(field, "keydown", (event) => {
      if (event.key !== "Escape" || field.value === "") return;
      event.preventDefault();
      event.stopPropagation();
      clearSettingsSearch();
    });
  }
  if (searchClearEl) lifetime.listen(searchClearEl, "click", () => clearSettingsSearch());
  if (keysFilter) {
    const field = keysFilter.input;
    lifetime.listen(field, "input", () => {
      pinnedRow = null;
      filters.shortcuts.query = field.value;
      applyFilter();
    });
  }
  if (modifiedEl) {
    lifetime.listen(modifiedEl, "click", () => {
      pinnedRow = null;
      filters.settings.modified = !filters.settings.modified;
      scrollEl.scrollTop = 0;
      syncToolbar();
      void applyCrossPageFilter();
    });
  }
  // Mod+F dentro il pannello cerca **nelle impostazioni**: il tasto della
  // ricerca nel documento sotto non ha senso mentre la modale comanda, e la
  // tastiera globale salta un tasto già gestito (`defaultPrevented`).
  lifetime.listen(panelEl, "keydown", (event) => {
    if (event.key.toLowerCase() !== "f" || !(event.ctrlKey || event.metaKey)) return;
    // Sulle scorciatoie (senza una ricerca in corso) cerca fra i tasti.
    const field = tab === "scorciatoie" && !settingsSearching() && keysFilter?.input.isConnected ? keysFilter.input : searchEl;
    if (event.altKey || event.shiftKey || !field) return;
    event.preventDefault();
    field.focus();
    field.select();
  });
  lifetime.add(onLanguage(() => syncToolbar()));
  // Un'impostazione può cambiare **da fuori di qui**: un comando
  // (`settings.set`), un plugin, un'altra finestra. L'evento non porta il valore
  // nuovo apposta — si rilegge, che è l'unica cosa che non può invecchiare.
  // L'errore per-campo della chiave che è cambiata decade con esso: il valore
  // autorevole è appena stato riletto, e un esito vecchio contraddirrebbe la
  // riga. Gli errori delle altre chiavi restano, perché il loro valore no.
  //
  // Una chiave che ha una scrittura in volo da una riga di qui la ridisegna
  // quella scrittura, al suo esito: l'evento che la scrittura stessa provoca
  // sarebbe un secondo aggiornamento uguale.
  const stopSetting = onEvent("setting_changed", (event) => {
    // Con una scrittura di qui in volo il motivo è di un testo più nuovo di lei.
    if (!pendingRows.has(event.key)) rowErrors.delete(event.key);
    if (lifetime.closed || panelEl.hidden) return;
    if (typeof event.key === "string" && pendingRows.has(event.key)) return;
    void refresh(event.key);
  });
  if (typeof stopSetting === "function") lifetime.add(stopSetting);
  // Il tema collegato si rimonta a ogni salvataggio dell'autore: la riga
  // «Ricaricato alle…» e la diagnosi si ridisegnano con lui.
  lifetime.add(on("theme-link", () => {
    if (!lifetime.closed && !panelEl.hidden) void render();
  }));
  // Puntatore, fuoco e scrittura portano le voci nell'anteprima dal vivo.
  bindPreview(bodyEl, lifetime, (key) => lastEntries.find((entry) => entry.spec.key === key));
  lifetime.add(() => previewIn(bodyEl)?.dispose());
  lifetime.listen(bodyEl, "input", (event) => {
    if (!isRestoringDrafts()) forgetRowError(event.target);
  });
  // Chromium, togliendo dal documento il campo che ha il fuoco, gli manda
  // `blur` e con esso il `change` di una casella modificata: il ridisegno per
  // un'altra chiave salvava così da solo il testo a metà. Quello non è un
  // gesto di chi scrive, e la bozza resta bozza; in cattura, prima del campo.
  lifetime.listen(bodyEl, "change", (event) => {
    if (isReplacingBody()) event.stopImmediatePropagation();
  }, { capture: true });
  bindWrites({
    pin: (key) => { pinnedRow = key; },
    row: (key) => bodyEl.querySelector<HTMLElement>(`[data-setting-key="${key}"]`),
    stale: (key) => void renderedForm?.rows.set(key, ""),
    closed: () => shellTabHandle !== null && !settingsOpen(),
    refresh,
    render,
    keepFocus() {
      const snapshot = focusSnapshot(false);
      return () => restoreFocus(snapshot);
    },
    own: (el) => void viewParts.add(el),
  });
  held = mountHeldFields(bodyEl, lifetime, {
    isOpen: settingsOpen,
    page: (key) => (key !== null && settingsSearching() ? tabOfSetting(key) : tab),
    async reveal(page) {
      resetFilters();
      searchMatches = null;
      await changeTab(page);
      await open();
    },
    restore: () => restoreDrafts(bodyEl),
    explain(key, refusal) {
      if (refusal === null) rowErrors.delete(key);
      else if (!rowErrors.has(key)) rowErrors.set(key, refusal);
    },
  });
  // Chiudere il vault mentre il pannello è aperto lascerebbe un form che parla
  // di un vault che non c'è: le impostazioni sono per-vault. Ma una scelta della
  // pagina «Componenti» che accende o spegne un formato (la lavagna) rimonta il
  // vault: `vault_closed` e subito `vault_opened` dello stesso `root`. Quella
  // non è una chiusura, e il pannello resta dov'è; per saperlo si aspetta un
  // momento prima di chiudere. Un altro vault che si apre chiude subito.
  let closing: { root: string; timer: ReturnType<typeof setTimeout> } | null = null;
  const stopClosing = () => {
    if (closing) clearTimeout(closing.timer);
    closing = null;
  };
  const stopVault = onEvent("vault_closed", (event) => {
    stopClosing();
    if (lifetime.closed) return;
    if (!settingsOpen()) {
      closeForVault();
      return;
    }
    const timer = setTimeout(() => {
      closing = null;
      if (!lifetime.closed) closeForVault();
    }, VAULT_REMOUNT_GRACE_MS);
    closing = { root: event.root, timer };
  });
  if (typeof stopVault === "function") lifetime.add(stopVault);
  const stopReopen = onEvent("vault_opened", (event) => {
    const pending = closing;
    if (!pending || lifetime.closed) return;
    stopClosing();
    if (event.root !== pending.root) closeForVault();
  });
  if (typeof stopReopen === "function") lifetime.add(stopReopen);
  lifetime.add(stopClosing);
  componentsPage = mountComponentsPage(lifetime, {
    visible: () => !lifetime.closed && !panelEl.hidden && tab === "componenti",
    reloadProvider: () => settingsHooks.reloadProvider(),
  });
  for (const stop of [registerComponentRow((id) => void openComponentRow(id)), registerSettingRow((key) => void openSettingsAt(key))]) lifetime.add(stop);
  shellTabHandle = options.shellTab
    ? mountSettingsShellTab(panelEl, lifetime, options.shellTab, {
        onMount(tabLife) {
          openedLifetime = tabLife;
          followSystem(tabLife, drawFigures);
          syncToolbar();
          if (!panelEl.contains(document.activeElement)) {
            tabButtons().find((button) => button.dataset.settingsPage === tab)?.focus();
          }
          return render();
        },
        onUnmount() {
          rowErrors.clear();
          if (!vaultGone) held?.leave();
          cleanupOpenState();
        },
      })
    : null;
  lifetime.add(() => {
    shellTabHandle = null;
    held = null;
    cancelCssSnippetsPreview();
    race.cancel();
    release?.();
    release = null;
    openedLifetime?.close();
    openedLifetime = null;
  });
  syncToolbar();
  return teardown;
}

let mountedTeardown: Teardown | null = null;

/// La pagina «Componenti»: vive quanto il pannello, così la sua ricerca e il suo
/// avviso non si ricostruiscono a ogni ridisegno della scheda.
export let componentsPage: ComponentsPage;

/// Quanto il pannello aspetta, dopo un `vault_closed`, il `vault_opened` dello
/// stesso vault che dice «era un rimontaggio».
const VAULT_REMOUNT_GRACE_MS = 2000;

export let settingsLifetime: Lifetime | null = null;

/// I foglietti delle scelte brevi del corpo: passano da un disegno all'altro.
let segments: Segments | null = null;

/// Il controllo degli aggiornamenti della scheda «Informazioni»: vive quanto il
/// pannello, e il suo esito ridisegna la scheda se è quella aperta.
export let updateChecker: UpdateChecker | null = null;

/// Come si scioglie la trappola del fuoco, quando il pannello è aperto.
///
/// È `null` a pannello chiuso, ed è il modo in cui `chiudi()` resta idempotente:
/// lo chiamano il pulsante, Escape e l'evento `vault_closed`, e senza questa
/// guardia il secondo giro rimetterebbe il fuoco dove stava *prima del primo*.
let release: (() => void) | null = null;
export let openedLifetime: Lifetime | null = null;
let shellTabHandle: SettingsShellTabHandle | null = null;
/// Il testo non salvato quando la linguetta se ne va (`settings-held.ts`).
let held: HeldFields | null = null;
/// La linguetta si chiude perché il vault se n'è andato: niente si scrive più.
let vaultGone = false;

/// Vero se le Impostazioni sono aperte, come finestra modale o come linguetta:
/// `release` da sola non basta perché vale soltanto per la modale.
export function settingsOpen(): boolean {
  return Boolean(release) || Boolean(shellTabHandle?.isOpen());
}

function cleanupOpenState(): void {
  openedLifetime = null;
  // Il corpo resta nella pagina, nascosto: senza questo l'orologio e gli
  // osservatori dell'anteprima girerebbero a impostazioni chiuse. Riaprire
  // ridisegna tutto.
  previewIn(bodyEl)?.dispose();
  race.cancel();
  cancelCssSnippetsPreview();
  void cancelThemePreview();
  componentsGeneration++;
  componentsPage?.reset();
  // Le scritture in volo finiscono anche a linguetta chiusa; con un altro vault
  // quella in fila finirebbe nelle sue impostazioni.
  if (vaultGone || !shellTabHandle) {
    dropWrites();
  }
  openDetails.clear();
  dimenticaTastiDisegno();
  dimenticaMotore();
  renderedTab = null;
  renderedForm = null;
  resetFilters();
  syncToolbar();
}

/// Chiude perché il vault se n'è andato, col suo testo e le sue scritture.
function closeForVault(): void {
  vaultGone = true;
  held?.forget(dropWrites());
  try {
    close();
    if (shellTabHandle) cleanupOpenState();
  } finally {
    vaultGone = false;
  }
}

async function open(): Promise<void> {
  if (settingsLifetime?.closed) return;
  if (shellTabHandle) {
    await shellTabHandle.open();
    return;
  }
  if (release) return;
  panelEl.hidden = false;
  syncToolbar();
  enterSurface(panelEl);
  release = trapFocus(panelEl, close);
  openedLifetime = openLifetime();
  followSystem(openedLifetime, drawFigures);
  tabButtons().find((button) => button.dataset.settingsPage === tab)?.focus();
  await render();
}

/// Apre le impostazioni sulla pagina che contiene la riga `key`, la scorre in
/// vista e mette `data-flash` per 1400 ms. Una riga che non c'è apre le
/// impostazioni e basta.
export async function openSettingsAt(key: string): Promise<void> {
  const owner = settingsLifetime;
  if (!owner || owner.closed) return;
  const targetPage = tabOfSetting(key);
  if (tab !== targetPage) {
    tab = targetPage;
    pinnedRow = null;
    componentsGeneration++;
    syncToolbar();
  }
  if (settingsOpen()) {
    if (shellTabHandle) await shellTabHandle.open();
    await render();
  } else {
    await open();
  }
  if (owner.closed || owner !== settingsLifetime) return;
  const rowEl = bodyEl.querySelector<HTMLElement>(`[data-setting-key="${CSS.escape(key)}"]`);
  if (rowEl) {
    rowEl.scrollIntoView?.({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    flashRow(rowEl);
  }
  // Il fuoco va al titolo della sezione della riga: chi usa la tastiera o un
  // lettore di schermo parte da lì (la riga è già al centro, niente scorrimento).
  rowEl
    ?.closest<HTMLElement>(".settings-section")
    ?.querySelector<HTMLElement>(".settings-section-title")
    ?.focus({ preventScroll: true });
}

export function close(): void {
  if (shellTabHandle) {
    shellTabHandle.close();
    return;
  }
  openedLifetime?.close();
  release?.();
  release = null;
  cleanupOpenState();
  exitSurface(panelEl, () => {
    panelEl.hidden = true;
  });
}

/// Quale disegno è l'ultimo chiesto.
///
/// Serve perché `disegna` è **ri-entrante**, e non per un caso di laboratorio:
/// un evento che arriva mentre un disegno legge ne fa partire un altro, e due
/// schede cliccate di fila ne fanno partire due. Svuotare *prima*
/// dell'`await` e appendere *dopo* darebbe «svuota, svuota, appendi N,
/// appendi N», cioè il contenuto doppio o due schede mescolate. Qui si costruisce prima e si sostituisce dopo, in un
/// colpo solo, e il disegno che arriva in ritardo si accorge di non essere più
/// l'ultimo e si ritira.
const race = new Race();

export async function render(): Promise<void> {
  renderStarts++;
  rendersInFlight++;
  try {
    await renderWhole();
  } finally {
    rendersInFlight--;
  }
}

async function buildSettingsPageNodes(): Promise<HTMLElement[]> {
  try {
    lastEntries = await settings();
    sawEntries();
  } catch (e: unknown) {
    if (tab !== "scorciatoie" && tab !== "info" && tab !== "vault" && tab !== "componenti") {
      return [row("muted settings-note", t("settings.read_failed", { reason: errorText(e) }))];
    }
    lastEntries = [];
  }
  const rows = formRows(lastEntries);
  const vis = visiblePages(rows);
  if (!vis.has(tab)) {
    tab = [...vis][0] ?? DEFAULT_PAGE;
  }
  const filter = filters.settings;
  void activeThemeName().then(setThemeName, () => undefined);
  if (settingsSearching()) {
    const result = renderCrossPageSearch(
      lastEntries,
      filter.query,
      filter.modified,
      pinnedRow,
      clearSettingsSearch,
      leaveSearchFor,
    );
    searchMatches = result.matchesByPage;
    drawNav(tabsEl, {
      currentPage: tab,
      visible: vis,
      modifiedCounts: modifiedCountsByPage(rows),
      searchMatches,
    });
    if (countEl) {
      countEl.textContent = plural(result.total, "settings.search.count.one", "settings.search.count");
    }
    return result.nodes;
  }
  searchMatches = null;
  drawNav(tabsEl, {
    currentPage: tab,
    visible: vis,
    modifiedCounts: modifiedCountsByPage(rows),
    searchMatches: null,
  });
  const nodes = await renderPage(tab, lastEntries);
  dressPageHead(nodes, tab, lastEntries, rows);
  return nodes;
}

/// Un risultato porta alla sua pagina: la ricerca si azzera e la pagina si apre.
function leaveSearchFor(pageId: string): void {
  filters.settings.query = "";
  filters.settings.modified = false;
  searchMatches = null;
  syncToolbar();
  selectTab(pageId, true);
}

async function renderWhole(): Promise<void> {
  const owner = settingsLifetime;
  if (!owner || owner.closed || owner !== settingsLifetime) return;
  const nodes = await race.last((expected) =>
    expected(
      buildSettingsPageNodes().catch((e: unknown) => [
        row("muted settings-note", t("settings.read_failed", { reason: errorText(e) })),
      ]),
    ),
  );
  if (!nodes || owner.closed || owner !== settingsLifetime) return;
  const selected = tabButtons().find((button) => button.dataset.settingsPage === tab);
  if (selected) bodyEl.setAttribute("aria-labelledby", selected.id);
  else bodyEl.removeAttribute("aria-labelledby");
  const scrollTop = scrollEl.scrollTop;
  const focused = bodyEl.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  const snapshot = focused ? focusSnapshot() : null;
  const carried = renderedTab === tab ? carryPendingRows(nodes) : [];
  setReplacingBody(true);
  try {
    if (renderedTab === tab) segments?.keep(bodyEl, nodes);
    replaceBody(bodyEl, nodes);
  } finally {
    setReplacingBody(false);
  }
  segments?.sync(bodyEl);
  drawFigures();
  renderedForm = isConfigPage(tab) ? formSnapshots.get(nodes) ?? null : null;
  for (const key of carried) renderedForm?.rows.set(key, "");
  restoreDrafts(bodyEl);
  rememberSavedValues(bodyEl);
  if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
  scrollEl.scrollTop = renderedTab === tab ? scrollTop : 0;
  if (snapshot && !focused?.isConnected && renderedTab === tab && document.activeElement === document.body) {
    restoreFocus(snapshot);
  }
  renderedTab = tab;
  syncToolbar();
  if (tab === "scorciatoie" && !searchMatches) applyFilter();
  else if (!searchMatches && countEl) countEl.textContent = "";
}

/// Le figure delle card che dipendono da altre voci, coi valori di adesso.
function drawFigures(): void {
  const values = new Map(lastEntries.map((entry) => [entry.spec.key, entry.value]));
  paintFigures(bodyEl, (key) => values.get(key));
}

/// Mette nel disegno nuovo, al posto della loro riga nuova, le righe in volo del
/// corpo di adesso; torna le loro chiavi.
function carryPendingRows(nodes: readonly HTMLElement[]): string[] {
  const carried: string[] = [];
  for (const key of pendingRows) {
    const selector = `.setting-row[data-setting-key="${CSS.escape(key)}"]`;
    const old = bodyEl.querySelector<HTMLElement>(selector);
    const fresh = nodes.map((node) => node.matches(selector) ? node : node.querySelector<HTMLElement>(selector)).find(Boolean);
    if (!old || !fresh) continue;
    old.hidden = false;
    fresh.replaceWith(old);
    carried.push(key);
  }
  return carried;
}

function isConfigPage(which: SettingsTab): boolean {
  return which !== "scorciatoie" && which !== "info" && which !== "vault" && which !== "componenti";
}

// --- l'aggiornamento per riga ------------------------------------------------
//
// Un `setting_changed` col pannello aperto cambiava di solito una riga sola, e
// ricostruiva tutto il corpo: centinaia di nodi rifatti, lo stile ricalcolato
// per tutti e una lettura dello scroll che lo forzava subito, a ogni passo del
// cursore dell'accento. Qui la scheda della configurazione rilegge le
// impostazioni, confronta ciò che ogni riga mostra con ciò che dovrebbe
// mostrare, e sostituisce solo le righe diverse, con il conto della loro
// sezione, il suo «Ripristina gruppo» e il numero nell'indice.
//
// Ricade sul ridisegno intero ciò che una riga sola non sa dire: un evento
// senza chiave («può essere cambiato tutto»), uno schema diverso (righe
// comparse, sparite o ridichiarate), le chiavi che cambiano più di una riga
// (`WHOLE_FORM_KEYS`) e ogni altra scheda.

/// Ciò che la scheda della configurazione disegnata mostra: lo schema delle sue
/// righe e, per ogni riga, ciò da cui dipende il suo disegno.
export interface FormSnapshot {
  schema: string;
  rows: Map<string, string>;
}

/// Il disegno della scheda della configurazione nel corpo adesso, o `null` se il
/// corpo mostra altro (un'altra scheda, un errore di lettura).
let renderedForm: FormSnapshot | null = null;

/// Lo stato di ogni disegno costruito, che diventa `renderedForm` solo quando
/// quel disegno entra davvero nel corpo.
export const formSnapshots = new WeakMap<HTMLElement[], FormSnapshot>();

/// Quanti ridisegni interi sono partiti e quanti sono in volo: un
/// aggiornamento per riga che ne incrocia uno si ritira e lascia fare a lui.
let renderStarts = 0;

let rendersInFlight = 0;

/// L'ultimo aggiornamento per riga chiesto: uno più vecchio si ritira, perché
/// quello nuovo rilegge e confronta tutte le righe comunque.
let rowsGeneration = 0;

/// I testi rifiutati vedono se il loro valore è cambiato.
function sawEntries(): void {
  held?.saw(lastEntries.map((entry) => [entry.spec.key, entry.value] as const));
}

/// Le righe della configurazione; la scorciatoia di un comando, anche spento, sta nella sua scheda (UX-026).
export function formRows(all: readonly SettingEntry[]): SettingEntry[] {
  const shortcuts = new Set(shortcutCommands().map((command) => keybindingKey(command.id)));
  return all.filter(
    (e) => !shortcuts.has(e.spec.key) && !isPermissionKey(e.spec.key) && !MANAGED_ELSEWHERE.has(e.spec.key),
  );
}

export function schemaOf(entries: readonly SettingEntry[]): string {
  return JSON.stringify(entries.map((entry) => entry.spec));
}

/// Ciò da cui dipende il disegno di una riga oltre il suo schema.
export function rowSignature(entry: SettingEntry): string {
  const key = entry.spec.key;
  return JSON.stringify([entry.value, entry.source, pendingRows.has(key), rowErrors.get(key) ?? null]);
}

/// I nodi che la vista mette nel controllo di una riga (il campo, l'esito):
/// tutto il resto che ci si trova l'ha messo qualcun altro — la veste di una
/// shell — e l'aggiornamento della riga lo lascia dov'è.
export const viewParts = new WeakSet<Element>();

/// Aggiorna `old` **sul posto** con il disegno di `next`: gli attributi della
/// riga, il testo e i nodi della vista nel controllo. La riga resta lo stesso
/// nodo, e i nodi di altri nel controllo — una veste col fuoco — non si
/// staccano mai: staccarli toglieva il fuoco a chi stava trascinando il
/// cursore. `hidden` è del filtro, e resta. Una riga che non ha la forma
/// attesa si sostituisce intera.
function patchRow(old: HTMLElement, next: HTMLElement): HTMLElement {
  const oldText = old.querySelector(":scope > .setting-text");
  const newText = next.querySelector(":scope > .setting-text");
  const oldControl = old.querySelector(":scope > .setting-control");
  const newControl = next.querySelector(":scope > .setting-control");
  if (!oldText || !newText || !oldControl || !newControl) {
    old.replaceWith(next);
    return next;
  }
  for (const name of old.getAttributeNames()) {
    if (name !== "hidden" && !next.hasAttribute(name)) old.removeAttribute(name);
  }
  for (const name of next.getAttributeNames()) {
    const value = next.getAttribute(name)!;
    if (name !== "hidden" && old.getAttribute(name) !== value) old.setAttribute(name, value);
  }
  oldText.replaceWith(newText);
  for (const child of [...oldControl.children]) if (viewParts.has(child)) child.remove();
  // I nodi della vista vanno prima: una veste sta subito dopo il campo che
  // pilota, e così lo ritrova al suo posto.
  oldControl.prepend(...newControl.children);
  return old;
}

/// Il corpo dopo un cambio di `key`: le righe sole quando si può, tutto se no.
function refresh(key: string | null | undefined): Promise<void> {
  const rowsWillDo =
    typeof key === "string" && key !== "" && !WHOLE_FORM_KEYS.has(key) &&
    isConfigPage(tab) && renderedTab === tab && renderedForm !== null &&
    renderedForm.rows.has(key) && rendersInFlight === 0 && !searchMatches;
  return rowsWillDo ? refreshRows() : render();
}

async function refreshRows(): Promise<void> {
  const owner = settingsLifetime;
  if (!owner || owner.closed) return;
  const generation = ++rowsGeneration;
  const starts = renderStarts;
  let entries: SettingEntry[];
  try {
    lastEntries = await settings();
    sawEntries();
    entries = formRows(lastEntries);
    await loadOwnListFields(entries);
  } catch {
    if (generation === rowsGeneration && starts === renderStarts) await render();
    return;
  }
  if (owner.closed || owner !== settingsLifetime || generation !== rowsGeneration || starts !== renderStarts) return;
  // L'anteprima prende i valori nuovi anche quando le righe restano ferme.
  previewIn(bodyEl)?.update(lastEntries);
  drawFigures();
  const form = renderedForm;
  if (!form || !isConfigPage(tab) || renderedTab !== tab || schemaOf(entries) !== form.schema) {
    await render();
    return;
  }
  const dirty = entries.filter(
    (entry) =>
      (WHOLE_FORM_KEYS.has(entry.spec.key) && form.rows.get(entry.spec.key) !== rowSignature(entry)) ||
      (form.rows.has(entry.spec.key) && form.rows.get(entry.spec.key) !== rowSignature(entry)),
  );
  if (dirty.length === 0) {
    drawNav(tabsEl, {
      currentPage: tab,
      visible: visiblePages(entries),
      modifiedCounts: modifiedCountsByPage(entries),
      searchMatches,
    });
    return;
  }
  if (dirty.some((entry) => WHOLE_FORM_KEYS.has(entry.spec.key))) {
    await render();
    return;
  }
  // Anche le righe che dipendono da una cambiata vanno ridisegnate.
  const dirtyKeys = new Set(dirty.map((entry) => entry.spec.key));
  for (const entry of entries) {
    const dep = placeOf(entry.spec.key)?.item.dep?.[0];
    if (dep !== undefined && dirtyKeys.has(dep) && form.rows.has(entry.spec.key) && !dirtyKeys.has(entry.spec.key)) dirty.push(entry);
  }
  const byKey = new Map(entries.map((entry) => [entry.spec.key, entry]));
  const touched = new Set<HTMLElement>();
  for (const entry of dirty) {
    const key = entry.spec.key;
    if (pendingRows.has(key)) continue;
    const old = bodyEl.querySelector<HTMLElement>(`.setting-row[data-setting-key="${CSS.escape(key)}"]`);
    if (!old) {
      await render();
      return;
    }
    const focused = old.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    const drafts = draftsIn(old);
    // Una riga che dice «Salvataggio…» si ridisegna: il testo battuto intanto
    // torna nel campo.
    const typing = drafts.every((draft) => old.querySelector<HTMLInputElement>(`[id="${CSS.escape(draft.id)}"]`)?.value === draft.value);
    if (focused && drafts.length > 0 && typing && !old.hasAttribute("aria-busy")) {
      const saved = renderRow(entry);
      applyDependency(saved, placeOf(key)?.item, byKey);
      // Una riga che si spegne perché è cambiata quella da cui dipende si rifà
      // anche mentre ci si scrive; il testo battuto resta nel campo.
      if (saved.dataset.depOff === old.dataset.depOff) {
        applySavedValues(old, saved, drafts, viewParts);
        continue;
      }
    }
    const snapshot = focused ? focusSnapshot(false) : null;
    let next: HTMLElement;
    setReplacingBody(true);
    try {
      const item = placeOf(key)?.item;
      const fresh = renderFormRow(entry, item);
      applyDependency(fresh, item, byKey);
      segments?.keep(old, [fresh]);
      next = patchRow(old, fresh);
    } finally {
      setReplacingBody(false);
    }
    segments?.sync(bodyEl);
    restoreDrafts(next);
    rememberSavedValues(next);
    if (snapshot && (!focused?.isConnected || document.activeElement !== focused)) restoreFocus(snapshot);
    form.rows.set(key, rowSignature(entry));
    const section = next.closest<HTMLElement>(".settings-section");
    if (section) touched.add(section);
  }
  // Le righe rifatte portano figure nuove, ancora da dipingere.
  drawFigures();
  drawNav(tabsEl, {
    currentPage: tab,
    visible: visiblePages(entries),
    modifiedCounts: modifiedCountsByPage(entries),
    searchMatches,
  });
  if (touched.size > 0) {
    for (const section of touched) {
      const sectionEntries = [...section.querySelectorAll<HTMLElement>(".setting-row[data-setting-key]")]
        .map((el) => byKey.get(el.dataset.settingKey ?? ""))
        .filter((e): e is SettingEntry => e !== undefined);
      const title = section.querySelector<HTMLElement>(".settings-section-title")?.textContent ?? "";
      refreshSectionHead(section, { title, rows: sectionEntries });
    }
  }
}

/// Il conto delle modificate e «Ripristina gruppo» di una sezione, rifatti
/// sulle sue righe di adesso, e il numero della sua voce nell'indice.
function refreshSectionHead(section: HTMLElement, group: Group): void {
  const head = section.querySelector<HTMLElement>(":scope > .settings-section-head");
  if (!head) return;
  head.querySelector(".settings-section-meta")?.remove();
  const oldReset = head.querySelector<HTMLButtonElement>(".settings-section-reset");
  const resetHadFocus = oldReset !== null && oldReset === document.activeElement;
  oldReset?.remove();
  delete section.dataset.modifiedCount;
  const changed = group.rows.filter(isModified);
  markModified({ section, head, body: head }, changed.length);
  const reset = groupReset(group, changed);
  if (section.dataset.untitled !== undefined) head.hidden = !reset;
  if (reset) {
    head.append(reset);
    if (resetHadFocus) reset.focus({ preventScroll: true });
  }
}

// --- filtro delle scorciatoie ----------------------------------------------
//
// Due schede si cercano — la configurazione e le scorciatoie — e ciascuna ha
// la sua ricerca: passare da una all'altra non deve lasciare «tema» a filtrare
// le scorciatoie. Le righe portano già quel che serve per filtrarle
// (`data-search`, `data-modified`), così il filtro non tocca l'IPC.

/// La riga appena scritta resta in vista anche se il filtro ora la
/// escluderebbe (azzerata sotto «Solo modificate», una combinazione cambiata
/// che non corrisponde più alla ricerca): sparire sotto il puntatore sarebbe
/// perdere il fuoco e l'esito. Vale finché il filtro non cambia.
let pinnedRow: string | null = null;

function resetFilters(): void {
  pinnedRow = null;
  resetFilterValues();
}

/// Azzera la ricerca della colonna (e «Solo modificate») e torna alla pagina.
function clearSettingsSearch(): void {
  pinnedRow = null;
  filters.settings.query = "";
  filters.settings.modified = false;
  searchMatches = null;
  syncToolbar();
  void applyCrossPageFilter();
  focusSearch();
}

/// Azzera il filtro delle scorciatoie.
function clearShortcutsFilter(): void {
  pinnedRow = null;
  filters.shortcuts.query = "";
  filters.shortcuts.modified = false;
  syncToolbar();
  applyFilter();
  focusKeysFilter();
}

/// Applica la ricerca cross-pagina in modo sincrono riusando `lastEntries`
/// senza rifare IPC a ogni tasto.
function applyCrossPageFilter(): void {
  const owner = settingsLifetime;
  if (!owner || owner.closed) return;
  const { query, modified } = filters.settings;
  const active = searchTerms(query).length > 0 || modified;
  const rows = formRows(lastEntries);
  const vis = visiblePages(rows);
  if (!active) {
    searchMatches = null;
    void render();
    return;
  }
  const result = renderCrossPageSearch(
    lastEntries,
    query,
    modified,
    pinnedRow,
    clearSettingsSearch,
    leaveSearchFor,
  );
  searchMatches = result.matchesByPage;
  drawNav(tabsEl, {
    currentPage: tab,
    visible: vis,
    modifiedCounts: modifiedCountsByPage(rows),
    searchMatches,
  });
  setReplacingBody(true);
  try {
    replaceBody(bodyEl, result.nodes);
  } finally {
    setReplacingBody(false);
  }
  segments?.sync(bodyEl);
  drawFigures();
  renderedForm = formSnapshots.get(result.nodes) ?? null;
  restoreDrafts(bodyEl);
  rememberSavedValues(bodyEl);
  if (countEl) {
    countEl.textContent = plural(result.total, "settings.search.count.one", "settings.search.count");
  }
}

/// Nasconde ciò che il filtro esclude nella pagina Scorciatoie.
function applyFilter(): void {
  for (const stale of bodyEl.querySelectorAll(".settings-empty")) stale.remove();
  if (tab !== "scorciatoie" || searchMatches) {
    if (!searchMatches && countEl) countEl.textContent = "";
    return;
  }
  const { query, modified } = filters.shortcuts;
  const terms = searchTerms(query);
  const active = terms.length > 0 || modified;
  let shown = 0;
  for (const item of bodyEl.querySelectorAll<HTMLElement>("[data-search]")) {
    const visible =
      (pinnedRow !== null && item.dataset.settingKey === pinnedRow) ||
      ((!modified || item.dataset.modified === "true") && matchesTerms(item.dataset.search ?? "", terms));
    item.hidden = !visible;
    if (visible) shown++;
  }
  hideEmptySubgroups(bodyEl);
  for (const section of sections()) {
    if (section.querySelector("[data-search]")) section.hidden = !section.querySelector("[data-search]:not([hidden])");
  }
  if (countEl) {
    countEl.textContent = active ? plural(shown, "settings.search.count.one", "settings.search.count") : "";
  }
  if (active && shown === 0) {
    const empty = document.createElement("div");
    empty.className = "settings-empty";
    const trimmed = query.trim();
    empty.append(row("settings-empty-text", trimmed
      ? t("settings.search.none", { query: trimmed })
      : t("settings.search.none_modified")));
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "settings-btn";
    clear.textContent = t("settings.search.clear");
    clear.addEventListener("click", clearShortcutsFilter);
    empty.append(clear);
    bodyEl.append(empty);
  }
}

function sections(): HTMLElement[] {
  return sectionsOf(bodyEl);
}

function focusSnapshot(withScroll = true): FocusSnapshot {
  return takeFocusSnapshot(scrollEl, withScroll);
}

function restoreFocus(snapshot: FocusSnapshot): void {
  applyFocusSnapshot(snapshot, bodyEl, scrollEl);
}

/// Le bozze dei campi sotto `root`.
function draftsIn(root: HTMLElement): Draft[] {
  return (held?.drafts() ?? []).filter((draft) => root.querySelector(`[id="${CSS.escape(draft.id)}"]`) !== null);
}

/// Le bozze tornano nei campi sotto `root`.
function restoreDrafts(root: HTMLElement): void {
  applyDrafts(held?.drafts() ?? [], root, viewParts);
}

export let componentsGeneration = 0;

export { blockedRows, pendingRows, refuseRow, rowErrorNode, rowErrors, rowPending, write, writeRow };
