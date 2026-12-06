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
  isDraftControl,
  isReplacingBody,
  noteSavedValues as applySavedValues,
  rememberSavedValues,
  restoreDrafts as applyDrafts,
  restoreFocus as applyFocusSnapshot,
  setReplacingBody,
  takeDrafts,
  typedControls,
  writtenRows,
  type FocusSnapshot,
} from "./settings-drafts";
import { settings } from "../host/query";
import type { SettingEntry } from "../host/contract";
import { onEvent } from "../state/kernel";
import { on } from "../state/store";
import { $ } from "../ui/dom";
import { trapFocus } from "../ui/a11y";
import { notify } from "../ui/notify";
import { keybindingKey, registerComponentRow, registerSettingRow, shortcutCommands } from "../ui/commands";
import { isPermissionKey } from "../ui/permissions";
import { errorText } from "../host/errors";
import { onLanguage, plural, t, type Key } from "../i18n/strings";
import { cancelThemePreview } from "../theme/theme";
import { mountComponentsPage, type ComponentsPage } from "./components-page";
import { enterSurface, exitSurface } from "../ui/motion";
import { icon } from "../ui/icons";
import { mountUpdateCheck, type UpdateChecker } from "./about";
import { reducedMotion } from "../theme/reduced-motion";
import { cancelCssSnippetsPreview } from "../theme/snippets";
import { openLifetime, type Lifetime, type Teardown } from "../ui/lifetime";
import { isModified, matchesTerms, searchTerms, sectionAnchor } from "./settings-model";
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
  modifiedCountsByPage,
  pageIdForEntry,
  renderSettingsNav,
  resolvePageId,
  visibleNavButtons,
  visiblePages,
} from "./settings-nav";
import { renderCrossPageSearch, renderPage } from "./settings-page";
import {
  buildToc as buildTocState,
  jumpToSection,
  sectionsOf,
  syncTocEntries as syncTocEntriesState,
  tocItem,
  updateTocCurrent as updateTocCurrentState,
  type TocState,
} from "./settings-toc";
import { hideEmptySubgroups } from "./settings-subgroups";
import { loadOwnListFields, renderRow } from "./settings-fields";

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

/// Barra di ricerca e indice: facoltativi per la stessa ragione. Una scocca che
/// non li ha resta un pannello che funziona, senza ricerca né indice.
let toolbarEl: HTMLElement | null = null;

let searchEl: HTMLInputElement | null = null;

let modifiedEl: HTMLButtonElement | null = null;

let countEl: HTMLElement | null = null;

let tocEl: HTMLElement | null = null;

let tocListEl: HTMLElement | null = null;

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
  /// di cartella.
  openVault(root: string): Promise<void>;
  /// Riscopre view e comandi. Serve dopo aver acceso o spento un componente:
  /// `set_plugin_enabled` monta e smonta **subito** lato host, ma la scoperta
  /// gira solo all'apertura del vault — senza questa chiamata le view di un
  /// plugin spento resterebbero appese nella sidebar, e quelle di uno appena
  /// acceso non comparirebbero fino al riavvio.
  reloadProvider(): Promise<void>;
}

export let settingsHooks: Hooks;

/// L'id della pagina corrente (da `SETTINGS_PAGES` in `settings-layout.ts`).
type SettingsTab = string;

const DEFAULT_PAGE: SettingsTab = SETTINGS_PAGES[0]?.id ?? "temi";

export let tab: SettingsTab = DEFAULT_PAGE;

/// Ultime impostazioni lette dall'host: la ricerca tra pagine le riusa senza
/// rifare IPC a ogni tasto.
let lastEntries: SettingEntry[] = [];

/// Conteggio delle corrispondenze per pagina durante una ricerca attiva.
let searchMatches: Map<string, number> | null = null;

/// La scheda dell'ultimo disegno: cambiarla riporta lo scroll in cima, un
/// ridisegno della stessa lo conserva.
let renderedTab: SettingsTab | null = null;

/// La sezione scelta con un clic nell'indice. Resta la voce attiva finché chi
/// legge non scorre di suo: lo scorrimento che il clic avvia non può portare
/// in cima le sezioni dell'ultimo schermo, e l'osservatore ne sceglierebbe
/// un'altra.
let chosenSection: string | null = null;

/// I tasti con cui si scorre il corpo da tastiera.
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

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

/// Un radiogroup è una sola fermata nel Tab: la selezione corrente resta
/// tabbabile, mentre le frecce spostano sia il fuoco sia il valore. La
/// sincronizzazione è ottimistica (prima della scrittura asincrona), e il
/// successivo render rilegge il valore autorevole dal kernel.
///
/// Un'opzione disabilitata (una cornice che il sistema non offre) non si
/// raggiunge con le frecce e non prende la fermata.
export function installRadioGroup(
  group: HTMLElement,
  select: (button: HTMLButtonElement) => void,
): void {
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
  if (buttons.length === 0) return;
  settleRadioGroup(group);

  const activate = (button: HTMLButtonElement): void => {
    for (const candidate of buttons) {
      const selected = candidate === button;
      candidate.setAttribute("aria-checked", String(selected));
      candidate.tabIndex = selected ? 0 : -1;
    }
    button.focus();
    select(button);
  };

  for (const button of buttons) {
    button.addEventListener("click", () => {
      if (!button.disabled) activate(button);
    });
    button.addEventListener("keydown", (event) => {
      const enabled = buttons.filter((candidate) => !candidate.disabled);
      const index = enabled.indexOf(button);
      if (index === -1) return;
      let next: number | null = null;
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        next = (index - 1 + enabled.length) % enabled.length;
      } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        next = (index + 1) % enabled.length;
      } else if (event.key === "Home") {
        next = 0;
      } else if (event.key === "End") {
        next = enabled.length - 1;
      }
      if (next === null) return;
      event.preventDefault();
      activate(enabled[next]!);
    });
  }
}

/// La fermata di un radiogroup: la scelta corrente se si può scegliere,
/// altrimenti la prima opzione disponibile.
export function settleRadioGroup(group: HTMLElement): void {
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
  const enabled = buttons.filter((button) => !button.disabled);
  const checked = enabled.find((button) => button.getAttribute("aria-checked") === "true");
  const tabbable = checked ?? enabled[0];
  for (const button of buttons) button.tabIndex = button === tabbable ? 0 : -1;
}

function selectTab(next: SettingsTab, focus: boolean): void {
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
  if (!release) {
    if (where !== null && where !== tab) {
      tab = where;
      componentsGeneration++;
    }
    if (where !== null) pinnedRow = key;
    await open();
  } else if (where !== null) {
    await changeTab(where);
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
  if (release) {
    if (tab !== "componenti") await changeTab("componenti");
  } else {
    if (tab !== "componenti") {
      tab = "componenti";
      pinnedRow = null;
      componentsGeneration++;
      syncToolbar();
    }
    await open();
  }
  if (owner.closed || owner !== settingsLifetime || !release || tab !== "componenti") return;
  await componentsPage.focusRow(id);
}

export function mountSettings(nextHooks: Hooks, parent?: Lifetime): Teardown {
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
  toolbarEl = optional("settings-toolbar");
  searchEl = optional<HTMLInputElement>("settings-search");
  modifiedEl = optional<HTMLButtonElement>("settings-modified");
  countEl = optional("settings-count");
  tocEl = optional("settings-toc");
  tocListEl = optional("settings-toc-list");
  tabsEl.setAttribute("role", "tablist");
  bodyEl.setAttribute("role", "tabpanel");
  bodyEl.id = settingsTabsId;
  const closeButton = $("#settings-close");
  if (closeButton.childElementCount === 0 && closeButton.textContent?.trim() === "") {
    closeButton.innerHTML = icon("close");
  }
  const searchIcon = optional("settings-search-icon");
  if (searchIcon) searchIcon.innerHTML = icon("search");
  lifetime.listen($("#open-settings"), "click", () => void open());
  lifetime.listen(closeButton, "click", () => close());
  renderSettingsNav(tabsEl, {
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
      const bucket = filterBucket(tab);
      if (!bucket) return;
      pinnedRow = null;
      chosenSection = null;
      filters[bucket].query = field.value;
      scrollEl.scrollTop = 0;
      if (bucket === "shortcuts") applyFilter();
      else void applyCrossPageFilter();
    });
  }
  if (modifiedEl) {
    lifetime.listen(modifiedEl, "click", () => {
      const bucket = filterBucket(tab);
      if (!bucket) return;
      pinnedRow = null;
      chosenSection = null;
      filters[bucket].modified = !filters[bucket].modified;
      scrollEl.scrollTop = 0;
      syncToolbar();
      if (bucket === "shortcuts") applyFilter();
      else void applyCrossPageFilter();
    });
  }
  lifetime.listen(scrollEl, "scroll", () => updateTocCurrent());
  // Chi scorre di suo (rotella, dito, barra, tasti) riprende la voce attiva
  // dalla posizione, anche se in fondo lo scorrimento non si muove più.
  const ownScroll = (): void => {
    if (chosenSection === null) return;
    chosenSection = null;
    updateTocCurrent();
  };
  lifetime.listen(scrollEl, "wheel", ownScroll, { passive: true });
  lifetime.listen(scrollEl, "touchmove", ownScroll, { passive: true });
  lifetime.listen(scrollEl, "pointerdown", (event) => {
    if (event.target === scrollEl) ownScroll();
  });
  lifetime.listen(scrollEl, "keydown", (event) => {
    if (!SCROLL_KEYS.has(event.key)) return;
    // I tasti di un controllo sono del controllo, non dello scorrimento.
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("input, textarea, select, button, [contenteditable]") || target?.matches("[role]")) return;
    ownScroll();
  });
  if (tocListEl) {
    lifetime.listen(tocListEl, "click", (event) => {
      const target = (event.target as Element | null)?.closest<HTMLButtonElement>("button[data-target]");
      if (target?.dataset.target) jumpTo(target.dataset.target);
    });
  }
  // Mod+F dentro il pannello cerca **nelle impostazioni**: il tasto della
  // ricerca nel documento sotto non ha senso mentre la modale comanda, e la
  // tastiera globale salta un tasto già gestito (`defaultPrevented`).
  lifetime.listen(panelEl, "keydown", (event) => {
    if (event.key.toLowerCase() !== "f" || !(event.ctrlKey || event.metaKey)) return;
    if (event.altKey || event.shiftKey || !searchEl || !toolbarEl || toolbarEl.hidden) return;
    event.preventDefault();
    searchEl.focus();
    searchEl.select();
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
    rowErrors.delete(event.key);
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
  // Quali campi ha toccato chi scrive: solo quelli possono avere una bozza da
  // portare oltre il ridisegno (#401).
  lifetime.listen(bodyEl, "input", (event) => {
    if (isDraftControl(event.target)) typedControls.add(event.target);
    forgetRowError(event.target);
  });
  // Chromium, togliendo dal documento il campo che ha il fuoco, gli manda
  // `blur` e con esso il `change` di una casella modificata: il ridisegno per
  // un'altra chiave salvava così da solo il testo a metà. Quello non è un
  // gesto di chi scrive, e la bozza resta bozza; in cattura, prima del campo.
  lifetime.listen(bodyEl, "change", (event) => {
    if (isReplacingBody()) event.stopImmediatePropagation();
  }, { capture: true });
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
    if (!release) {
      close();
      return;
    }
    const timer = setTimeout(() => {
      closing = null;
      if (!lifetime.closed) close();
    }, VAULT_REMOUNT_GRACE_MS);
    closing = { root: event.root, timer };
  });
  if (typeof stopVault === "function") lifetime.add(stopVault);
  const stopReopen = onEvent("vault_opened", (event) => {
    const pending = closing;
    if (!pending || lifetime.closed) return;
    stopClosing();
    if (event.root !== pending.root) close();
  });
  if (typeof stopReopen === "function") lifetime.add(stopReopen);
  lifetime.add(stopClosing);
  componentsPage = mountComponentsPage(lifetime, {
    visible: () => !lifetime.closed && !panelEl.hidden && tab === "componenti",
    reloadProvider: () => settingsHooks.reloadProvider(),
  });
  for (const stop of [registerComponentRow((id) => void openComponentRow(id)), registerSettingRow((key) => void openSettingsAt(key))]) lifetime.add(stop);
  lifetime.add(() => {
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

/// Il controllo degli aggiornamenti della scheda «Informazioni»: vive quanto il
/// pannello, e il suo esito ridisegna la scheda se è quella aperta.
export let updateChecker: UpdateChecker | null = null;

/// Come si scioglie la trappola del fuoco, quando il pannello è aperto.
///
/// È `null` a pannello chiuso, ed è il modo in cui `chiudi()` resta idempotente:
/// lo chiamano il pulsante, Escape e l'evento `vault_closed`, e senza questa
/// guardia il secondo giro rimetterebbe il fuoco dove stava *prima del primo*.
export let release: (() => void) | null = null;

/// La vita di un'apertura del pannello: si chiude con lui. Ci vive ciò che sta
/// sopra le impostazioni e non deve restarci senza (`Tutti i componenti`).
export let openedLifetime: Lifetime | null = null;

async function open(): Promise<void> {
  if (settingsLifetime?.closed || release) return;
  panelEl.hidden = false;
  syncToolbar();
  enterSurface(panelEl);
  // Il fuoco entra e resta: mentre le impostazioni sono aperte, sono quello che
  // si sta facendo (è la ragione per cui stanno sopra tutto anche visivamente,
  // scritto accanto al loro `z-index`). Una modale da cui il linguetta scappa mette
  // chi non vede a parlare con la UI sotto, che è ancora lì e non è più quella
  // che ha davanti.
  release = trapFocus(panelEl, close);
  openedLifetime = openLifetime();
  // La trappola mette il fuoco sul primo controllo, che nella scocca è la
  // chiusura: si comincia invece dalla pagina corrente, che dice dove si è.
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
  if (release) await render();
  else await open();
  if (owner.closed || owner !== settingsLifetime) return;
  const rowEl = bodyEl.querySelector<HTMLElement>(`[data-setting-key="${CSS.escape(key)}"]`);
  if (rowEl) {
    rowEl.scrollIntoView?.({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    flashRow(rowEl);
  }
  const section = rowEl?.closest<HTMLElement>(".settings-section");
  if (section?.id) jumpTo(section.id);
}

export function close(): void {
  openedLifetime?.close();
  openedLifetime = null;
  release?.();
  race.cancel();
  cancelCssSnippetsPreview();
  void cancelThemePreview();
  componentsGeneration++;
  componentsPage?.reset();
  pendingRows.clear();
  blockedRows.clear();
  nextWrites.clear();
  rowErrors.clear();
  writtenRows.clear();
  openDetails.clear();
  dimenticaTastiDisegno();
  dimenticaMotore();
  release = null;
  renderedTab = null;
  renderedForm = null;
  resetFilters();
  if (searchEl) searchEl.value = "";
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

async function renderWhole(): Promise<void> {
  const owner = settingsLifetime;
  if (!owner || owner.closed || owner !== settingsLifetime) return;
  const nodes = await race.last(async (expected) => {
    return expected(
      (async (): Promise<HTMLElement[]> => {
        try {
          lastEntries = await settings();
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
        const searching = tab !== "scorciatoie" && (searchTerms(filter.query).length > 0 || filter.modified);
        if (searching) {
          const result = renderCrossPageSearch(
            lastEntries,
            filter.query,
            filter.modified,
            pinnedRow,
            clearCurrentFilter,
            (pageId) => {
              filters.settings.query = "";
              filters.settings.modified = false;
              searchMatches = null;
              syncToolbar();
              selectTab(pageId, true);
            },
          );
          searchMatches = result.matchesByPage;
          renderSettingsNav(tabsEl, {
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
        renderSettingsNav(tabsEl, {
          currentPage: tab,
          visible: vis,
          modifiedCounts: modifiedCountsByPage(rows),
          searchMatches: null,
        });
        return renderPage(tab, lastEntries);
      })().catch((e: unknown) => [
        row("muted settings-note", t("settings.read_failed", { reason: errorText(e) })),
      ]),
    );
  });
  if (!nodes || owner.closed || owner !== settingsLifetime) return;
  const selected = tabButtons().find((button) => button.dataset.settingsPage === tab);
  if (selected) bodyEl.setAttribute("aria-labelledby", selected.id);
  else bodyEl.removeAttribute("aria-labelledby");
  const scrollTop = scrollEl.scrollTop;
  const focused = bodyEl.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  const snapshot = focused ? focusSnapshot() : null;
  const drafts = takeDrafts(bodyEl);
  writtenRows.clear();
  const carried = renderedTab === tab ? carryPendingRows(nodes) : [];
  setReplacingBody(true);
  try {
    bodyEl.replaceChildren(...nodes);
  } finally {
    setReplacingBody(false);
  }
  renderedForm = isConfigPage(tab) ? formSnapshots.get(nodes) ?? null : null;
  for (const key of carried) renderedForm?.rows.set(key, "");
  if (renderedTab === tab) restoreDrafts(drafts, bodyEl);
  else chosenSection = null;
  rememberSavedValues(bodyEl);
  if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
  scrollEl.scrollTop = renderedTab === tab ? scrollTop : 0;
  if (snapshot && !focused?.isConnected && renderedTab === tab && document.activeElement === document.body) {
    restoreFocus(snapshot);
  }
  renderedTab = tab;
  syncToolbar();
  buildToc();
  if (tab === "scorciatoie") applyFilter();
  else if (!searchMatches && countEl) countEl.textContent = "";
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
    entries = formRows(lastEntries);
    await loadOwnListFields(entries);
  } catch {
    if (generation === rowsGeneration && starts === renderStarts) await render();
    return;
  }
  if (owner.closed || owner !== settingsLifetime || generation !== rowsGeneration || starts !== renderStarts) return;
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
    renderSettingsNav(tabsEl, {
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
    const drafts = takeDrafts(old);
    if (focused && drafts.length > 0) {
      applySavedValues(old, renderRow(entry), drafts, viewParts);
      continue;
    }
    const snapshot = focused ? focusSnapshot(false) : null;
    let next: HTMLElement;
    setReplacingBody(true);
    try {
      next = patchRow(old, renderFormRow(entry, placeOf(key)?.item));
    } finally {
      setReplacingBody(false);
    }
    writtenRows.delete(key);
    restoreDrafts(drafts, next);
    rememberSavedValues(next);
    if (snapshot && (!focused?.isConnected || document.activeElement !== focused)) restoreFocus(snapshot);
    form.rows.set(key, rowSignature(entry));
    const section = next.closest<HTMLElement>(".settings-section");
    if (section) touched.add(section);
  }
  renderSettingsNav(tabsEl, {
    currentPage: tab,
    visible: visiblePages(entries),
    modifiedCounts: modifiedCountsByPage(entries),
    searchMatches,
  });
  if (touched.size > 0) {
    const byKey = new Map(entries.map((entry) => [entry.spec.key, entry]));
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
  if (reset) {
    head.append(reset);
    if (resetHadFocus) reset.focus({ preventScroll: true });
  }
  const link = tocListEl?.querySelector<HTMLButtonElement>(`button[data-target="${CSS.escape(section.id)}"]`);
  const item = link?.closest("li");
  if (!link || !item) return;
  const next = tocItem(section);
  next.hidden = item.hidden;
  const nextLink = next.querySelector<HTMLButtonElement>("button")!;
  if (link.hasAttribute("aria-current")) nextLink.setAttribute("aria-current", "true");
  const linkHadFocus = document.activeElement === link;
  item.replaceWith(next);
  if (linkHadFocus) nextLink.focus({ preventScroll: true });
}

// --- ricerca e filtro -------------------------------------------------------
//
// Due schede si cercano — la configurazione e le scorciatoie — e ciascuna ha
// la sua ricerca: passare da una all'altra non deve lasciare «tema» a filtrare
// le scorciatoie. Le righe portano già quel che serve per filtrarle
// (`data-search`, `data-modified`), così il filtro non tocca l'IPC.

type FilterableTab = "settings" | "shortcuts";

interface Filter {
  query: string;
  modified: boolean;
}

const filters: Record<FilterableTab, Filter> = {
  settings: { query: "", modified: false },
  shortcuts: { query: "", modified: false },
};

/// La riga appena scritta resta in vista anche se il filtro ora la
/// escluderebbe (azzerata sotto «Solo modificate», una combinazione cambiata
/// che non corrisponde più alla ricerca): sparire sotto il puntatore sarebbe
/// perdere il fuoco e l'esito. Vale finché il filtro non cambia.
let pinnedRow: string | null = null;

function resetFilters(): void {
  pinnedRow = null;
  for (const filter of Object.values(filters)) {
    filter.query = "";
    filter.modified = false;
  }
}

function filterBucket(which: SettingsTab): FilterableTab | null {
  if (which === "scorciatoie") return "shortcuts";
  if (which === "info" || which === "vault") return null;
  return "settings";
}

function clearCurrentFilter(): void {
  const bucket = filterBucket(tab);
  if (!bucket) return;
  pinnedRow = null;
  filters[bucket].query = "";
  filters[bucket].modified = false;
  searchMatches = null;
  syncToolbar();
  if (bucket === "shortcuts") applyFilter();
  else void applyCrossPageFilter();
  searchEl?.focus();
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
    clearCurrentFilter,
    (pageId) => {
      filters.settings.query = "";
      filters.settings.modified = false;
      searchMatches = null;
      syncToolbar();
      selectTab(pageId, true);
    },
  );
  searchMatches = result.matchesByPage;
  renderSettingsNav(tabsEl, {
    currentPage: tab,
    visible: vis,
    modifiedCounts: modifiedCountsByPage(rows),
    searchMatches,
  });
  setReplacingBody(true);
  try {
    bodyEl.replaceChildren(...result.nodes);
  } finally {
    setReplacingBody(false);
  }
  renderedForm = formSnapshots.get(result.nodes) ?? null;
  rememberSavedValues(bodyEl);
  if (countEl) {
    countEl.textContent = plural(result.total, "settings.search.count.one", "settings.search.count");
  }
  buildToc();
}

/// La barra segue la pagina: si vede dove c'è qualcosa da cercare, e il campo
/// dice che cosa cerca.
function syncToolbar(): void {
  if (!toolbarEl) return;
  const bucket = filterBucket(tab);
  toolbarEl.hidden = bucket === null;
  if (!bucket) return;
  const filter = filters[bucket];
  if (searchEl) {
    if (searchEl.value !== filter.query) searchEl.value = filter.query;
    const shortcuts = bucket === "shortcuts";
    searchEl.setAttribute("aria-label", t(shortcuts ? "settings.shortcuts.filter" : "settings.search"));
    searchEl.placeholder = t(shortcuts ? "settings.shortcuts.filter_placeholder" : "settings.search.placeholder");
  }
  modifiedEl?.setAttribute("aria-pressed", String(filter.modified));
}

/// Nasconde ciò che il filtro esclude nella pagina Scorciatoie.
function applyFilter(): void {
  for (const stale of bodyEl.querySelectorAll(".settings-empty")) stale.remove();
  if (tab !== "scorciatoie") {
    if (!searchMatches && countEl) countEl.textContent = "";
    syncTocEntries();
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
    clear.addEventListener("click", clearCurrentFilter);
    empty.append(clear);
    bodyEl.append(empty);
  }
  syncTocEntries();
}

// --- l'indice delle sezioni (delegato a `settings-toc.ts`) ------------------

function tocState(): TocState {
  return {
    bodyEl,
    scrollEl,
    tocEl,
    tocListEl,
    get chosenSection() {
      return chosenSection;
    },
    set chosenSection(value: string | null) {
      chosenSection = value;
    },
  };
}

function sections(): HTMLElement[] {
  return sectionsOf(bodyEl);
}

function buildToc(): void {
  buildTocState(tocState());
}

function syncTocEntries(): void {
  syncTocEntriesState(tocState());
}

function updateTocCurrent(): void {
  updateTocCurrentState(tocState());
}

function jumpTo(id: string): void {
  jumpToSection(tocState(), id);
}

/// Una sezione: il titolo (un `h3` che l'indice sa raggiungere), le azioni
/// dell'intestazione e il corpo — una scheda per le righe, o un contenitore
/// semplice quando dentro ci stanno altre schede.
export interface SectionParts {
  section: HTMLElement;
  head: HTMLElement;
  body: HTMLElement;
}

export function sectionBlock(title: string, index: number, options: { card?: boolean; hint?: string } = {}): SectionParts {
  const section = document.createElement("section");
  section.className = "settings-section";
  section.id = sectionAnchor(title, index);
  const head = document.createElement("div");
  head.className = "settings-section-head";
  const heading = document.createElement("h3");
  heading.className = "settings-section-title";
  heading.id = `${section.id}-title`;
  heading.tabIndex = -1;
  heading.textContent = title;
  head.append(heading);
  section.setAttribute("aria-labelledby", heading.id);
  section.append(head);
  if (options.hint) section.append(row("muted settings-section-hint", options.hint));
  const body = document.createElement("div");
  body.className = options.card === false ? "settings-section-body" : "settings-card";
  section.append(body);
  return { section, head, body };
}

/// Il conto delle righe modificate di una sezione, detto accanto al titolo e
/// ripreso dall'indice.
export function markModified(parts: SectionParts, count: number): void {
  if (count === 0) return;
  parts.section.dataset.modifiedCount = String(count);
  const meta = document.createElement("span");
  meta.className = "settings-section-meta";
  meta.textContent = plural(count, "settings.group.modified.one", "settings.group.modified");
  parts.head.querySelector(".settings-section-title")?.after(meta);
}

/// Scritture in volo e fallite, per chiave: è ciò che disegna l'esito vicino
/// al controllo (U53) invece di dirlo solo in un toast lontano dalla riga.
///
/// Non sono un bus né uno store: due contenitori di questo pannello, letti da
/// `renderRow`/`renderPermission` e scritti da `writeRow` e dal watcher
/// `setting_changed`. La chiusura le svuota, così una riapertura non ritrova
/// esiti di un vault che non c'è più.
export const pendingRows = new Set<string>();

interface RowError {
  message: string;
  input: string;
}

export const rowErrors = new Map<string, RowError>();

/// L'esito di una scrittura in volo, vicino al controllo che l'ha chiesta.
///
/// Il testo riusa una chiave esistente via `t()` (nessuna attesa P8): la riga
/// è marcata `aria-busy`, e un secondo invio dalla stessa riga si mette in fila
/// dietro quello in volo (`writeRow`).
export function rowPending(): HTMLElement {
  const el = row("setting-pending", t("save.saving"));
  viewParts.add(el);
  el.setAttribute("role", "status");
  return el;
}

/// L'esito di una scrittura fallita, vicino al controllo che l'ha chiesta.
///
/// Il controllo mostra il valore autorevole appena riletto, e qui sotto resta
/// l'input che l'utente aveva provato: nessuno dei due sparisce in un toast.
/// `role="alert"` lo annuncia a chi non guarda lo schermo.
export function rowErrorNode(err: RowError): HTMLElement {
  const box = document.createElement("div");
  viewParts.add(box);
  box.className = "setting-error";
  box.setAttribute("role", "alert");
  box.append(row("setting-error-message", err.message));
  if (err.input !== "") box.append(row("setting-attempted", err.input));
  return box;
}

/// Come si scrive una riga, oltre al suo valore.
interface RowWriteOptions {
  /// La frase da dire se non è andata: un permesso non cambiato e
  /// un'impostazione non cambiata sono due cose diverse per chi legge, e dirle
  /// uguali manderebbe a cercare il difetto nella scheda sbagliata.
  failure?: Key;
  /// La scrittura è un **cambio rispetto al valore disegnato** (una voce
  /// aggiunta o tolta da una lista), non un valore intero: una seconda
  /// scrittura partita dallo stesso disegno perderebbe la prima. La riga in
  /// volo allora si spegne finché l'esito non la ridisegna.
  block?: boolean;
}

/// Una scrittura chiesta da una riga.
interface RowWrite {
  attempted: string | null;
  action: () => Promise<void>;
  failure: Key;
}

/// La scrittura che aspetta quella in volo della stessa chiave: una sola, la
/// più recente. Le richieste di mezzo non partono mai.
const nextWrites = new Map<string, RowWrite>();

/// Le righe in volo spente (`block`): le sole i cui controlli si disabilitano.
export const blockedRows = new Set<string>();

/// Scrive una riga, e la ridisegna (con `refresh`, la riga sola quando si
/// può): la sourceLabel cambia insieme al valore, e un form che non si
/// ridisegnasse mostrerebbe «valore predefinito» sotto un valore appena scelto.
///
/// La riga in volo **resta usabile** e il fuoco resta dov'è (A03): dice
/// l'attesa con `aria-busy` e la riga «Salvataggio…», e chi continua a
/// scegliere — un cursore tenuto premuto, due clic di fila — non perde il gesto.
/// Le scritture della stessa chiave sono in fila: una sola in volo, e dietro
/// solo l'ultima chiesta, che prende il posto di quella che aspettava. Così
/// all'host arrivano in ordine, l'ultima vince e una vecchia non la può
/// sovrascrivere. Il ridisegno arriva una volta, quando la fila è vuota.
///
/// `attempted` è l'input che l'utente aveva provato, come lo scriverebbe un
/// umano (`null` dove non c'è un input: azzera): se l'ultima scrittura della
/// fila non va, resta sotto la riga mentre il controllo torna al valore
/// autorevole. L'esito di una scrittura superata da una più nuova non conta:
/// vale quello della volontà più recente.
export async function writeRow(
  key: string,
  attempted: string | null,
  action: () => Promise<void>,
  options: RowWriteOptions = {},
): Promise<void> {
  const request: RowWrite = { attempted, action, failure: options.failure ?? "settings.not_changed" };
  pinnedRow = key;
  if (pendingRows.has(key)) {
    nextWrites.set(key, request);
    return;
  }
  // Dove stava guardando l'utente: se il ridisegno dell'esito toglie il
  // controllo che aveva il fuoco (lo ricostruisce), il fuoco torna sul
  // controllo nuovo della stessa riga invece di cadere su BODY (A03). Senza lo
  // scroll: lo rimette già il ridisegno intero, e la riga sola non lo cambia.
  const snapshot = focusSnapshot(false);
  pendingRows.add(key);
  if (options.block) blockedRows.add(key);
  rowErrors.delete(key);
  // Dopo il gesto che l'ha chiesta, non dentro: un radiogroup attiva e poi
  // sposta il fuoco nello stesso giro.
  await Promise.resolve();
  if (pendingRows.has(key)) markPending(key, options.block === true);
  let failed: RowError | null = null;
  for (let current: RowWrite | undefined = request; current; current = nextWrites.get(key)) {
    nextWrites.delete(key);
    try {
      await current.action();
      failed = null;
    } catch (e) {
      failed = { message: t(current.failure, { reason: errorText(e) }), input: current.attempted ?? "" };
    }
  }
  if (failed) rowErrors.set(key, failed);
  else rowErrors.delete(key);
  pendingRows.delete(key);
  blockedRows.delete(key);
  // Il testo di questa riga ha avuto il suo esito: il ridisegno mostra il
  // valore autorevole e non lo riporta come bozza (l'input provato, se è
  // andata male, sta già sotto la riga).
  writtenRows.add(key);
  await refresh(key);
  // Ripara solo ciò che il ridisegno ha rotto: se nel frattempo l'utente si è
  // spostato, il focus attuale non si tocca.
  if (document.activeElement === document.body) restoreFocus(snapshot);
}

/// Il giro di pending **sulla riga sola**: la riga dice l'attesa, e solo una
/// riga `block` spegne i suoi controlli. Il ridisegno resta uno, dopo l'esito,
/// perché cambia la provenienza.
function markPending(key: string, block: boolean): void {
  const el = bodyEl.querySelector<HTMLElement>(`[data-setting-key="${key}"]`);
  if (!el) return;
  // La riga ora mostra l'attesa, che nessuno stato salvato dice: il prossimo
  // aggiornamento la ridisegna comunque.
  renderedForm?.rows.set(key, "");
  el.setAttribute("aria-busy", "true");
  el.querySelector(".setting-error")?.remove();
  el.querySelector(".setting-text")?.append(rowPending());
  if (!block) return;
  for (const node of el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("input, select, button")) {
    node.disabled = true;
  }
}

/// Un valore che la riga stessa rifiuta prima di scriverlo (un numero che non
/// è il numero scritto, una scorciatoia che non si sa premere): come per un
/// rifiuto dell'host, il controllo torna al valore salvato e sotto la riga
/// restano il motivo e ciò che si era scritto. Niente parte verso l'host, e il
/// valore salvato resta quello che era.
export function refuseRow(key: string, message: string, attempted: string): void {
  rowErrors.set(key, { message, input: attempted });
  // Il testo rifiutato non è una bozza da portare oltre il ridisegno: sta già
  // sotto la riga.
  writtenRows.add(key);
  pinnedRow = key;
  const snapshot = focusSnapshot(false);
  void refresh(key).then(() => {
    if (document.activeElement === document.body) restoreFocus(snapshot);
  });
}

/// Chi torna a scrivere in una riga rifiutata non porta con sé l'esito di
/// prima: il motivo valeva per ciò che aveva scritto allora (IMP-022).
function forgetRowError(target: EventTarget | null): void {
  if (!(target instanceof Element)) return;
  const row = target.closest<HTMLElement>("[data-setting-key]");
  const key = row?.dataset.settingKey;
  if (!row || key === undefined || !rowErrors.has(key)) return;
  rowErrors.delete(key);
  row.querySelector(".setting-error")?.remove();
  // La riga non dice più ciò che il suo stato ricordato dice: il prossimo
  // aggiornamento la ridisegna.
  renderedForm?.rows.set(key, "");
}

/// Scrive senza una riga (banner dei tasti proposti, catalogo dei temi,
/// registro dei vault): qui non c'è un controllo a cui legare l'esito, e
/// l'errore resta nel toast come prima.
export async function write(
  action: () => Promise<void>,
  failure: Key = "settings.not_changed",
): Promise<void> {
  try {
    await action();
  } catch (e) {
    notify(t(failure, { reason: errorText(e) }), "guasto");
  }
  // `render` rimette il focus sullo stesso controllo della stessa riga (A03):
  // qui non si tocca né focus né valori, così l'input successivo resta quello
  // digitato dall'utente.
  await render();
}

function focusSnapshot(withScroll = true): FocusSnapshot {
  return takeFocusSnapshot(scrollEl, withScroll);
}

function restoreFocus(snapshot: FocusSnapshot): void {
  applyFocusSnapshot(snapshot, bodyEl, scrollEl);
}

function restoreDrafts(drafts: readonly { id: string; value: string; base: string }[], root: HTMLElement): void {
  applyDrafts(drafts, root, viewParts);
}

export let componentsGeneration = 0;
