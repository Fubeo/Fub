// Il punto di montaggio della shell — e nient'altro.
//
// Qui si compone: si accendono i moduli di dominio, si iniettano i pochi
// collegamenti che due moduli non devono prendersi da sé (o sarebbero un ciclo
// di import), si apre il vault. Non c'è logica di dominio, e la regola per
// tenerlo così è semplice: se una funzione nuova risponde alla domanda «cosa fa
// questo pannello», non va qui — va nel pannello. È il file che, cresciuto per
// somma di eccezioni a quella regola, era arrivato a 1622 righe con 81 funzioni
// e 18 variabili globali (§1.1, §1.2).
//
// Nessun CSS importato qui: la struttura è dell'ingresso che sceglie la shell
// (`main.ts`, `entrypoints/mobile-main.ts`), perché un altro ingresso ne porta
// un'altra. Foglio e pelle del tema di serie li monta il caricatore
// (`theme/loader.ts`) da `mountTheme`, qui sotto: sostituiti, non accatastati.
import { pickVaultLocation } from "./platform/vault-picker";
import { api, window as nativeWindow } from "./host/ipc";
import { resolvedReference, settings } from "./host/query";
import { forwardNotice, onEvent, startKernelRouter } from "./state/kernel";
import { settingTouches } from "./state/setting-change";
import { mountLocale } from "./state/locale";
import { emit, on, setVaultName, state } from "./state/store";
import { loadLayout, layout as paneLayout, split as splitPane, closePane } from "./state/layout";
import { loadCommandSpecs } from "./state/vault";
import { $ } from "./ui/dom";
import { takeNoticeAfterReload } from "./ui/intents";
import { mountLinkPreview } from "./ui/link-preview";
import {
  currentToolbarForm,
  DEFAULT_TOOLBAR_FORM,
  FORMATBAR_EVENT,
  TOOLBAR_SETTING,
  toggledToolbarForm,
  toolbarFormOf,
  type ToolbarForm,
} from "./panels/format-bar";
import { MINIBAR_SETTING, miniBarModeOf } from "./panels/mini-bar";
import { listenForFailures, mountNotifications, notify, setWatcherOff } from "./ui/notify";
import { listenForRenderingNotices } from "./ui/rendering-notice";
import { writeClipboardText } from "./platform/clipboard";
import { closeCommandPalette, openCommandPalette, startCommand } from "./ui/palette";
import {
  allCommands,
  canImportDrawing,
  displayBinding,
  loadKeyOverrides,
  mountKeyOverrides,
  NEW_DRAWING,
  newEntries,
  pickDrawingImport,
  registerCommandForm,
  registerCommandStarter,
  registerDrawingImport,
  registerShellCommand,
} from "./ui/commands";
import { mountKeyboard } from "./ui/keyboard";
import { openVaultExport, VAULT_EXPORT } from "./ui/vault-export";
import { IMPORT_PREPARE, openNoteImport } from "./ui/note-import";
import { openLifetime, type Lifetime, type Teardown } from "./ui/lifetime";
import { enterVaultPanel, mountSidebarCommands, showPanel } from "./panels/sidebar";
import { revealSidePanel, setSidePanelController, toggleSidePanel, type SidePanel } from "./ui/side-panels";
import { mountPanelHost, refreshAllPanels } from "./ui/panel-host";
import { mountDeclaredViews, mountViewInvalidation } from "./ui/views";
import { openPrimaryView, opensWithoutParams, primaryViews } from "./ui/primary-views";
import { mountTitlebar } from "./ui/titlebar";
import { mountLongPressMenus } from "./ui/long-press";
import { mountSystemMenuGuard } from "./ui/system-menu";
import { mountMenuRelease } from "./ui/menu-release";
import { mountPerfProbe } from "./perf/mount";
import { platformSupports } from "./platform/capabilities";
import { mountAppMenu } from "./ui/app-menu";
import { mountWebviewFocusMonitor } from "./ui/node";
import { registerMermaidRenderer } from "./ui/mermaid";
import { askVaultProfile, isNewVault, mountOnboarding, type VaultProfileHooks } from "./ui/onboarding";
import { mountIncomingLinks, URI_ALLOWED } from "./ui/incoming-links";
import { mountWebViewer } from "./ui/web-viewer";
import { confirm } from "./platform/confirm";
import { registerBaseRenderer } from "./editors/base/renderer";
import { applyRailMachineSettings, mountRail, refreshRailShortcuts, syncRail } from "./panels/rail";
import { applySlashSettings } from "./panels/slash/prefs";
import { mountStrings, onLanguage, resolvedLanguage, t, type Key } from "./i18n/strings";
import { mountSplitter } from "./kit";
import { mountActivity } from "./panels/activity";
import { hostRemindersPort, mountReminders } from "./panels/reminders";
import { mountSettings, openSettingsAt } from "./panels/settings";
import { closeShellTab, openShellTab, registerShellTab } from "./state/shell-tabs";
import { currentTheme, mountTheme } from "./theme/theme";
import { fallito, fase, pronta } from "./avvio/consegna";
import { onContentLookChange } from "./theme/content-look";
import { focusedContextMode, focusedDocumentHistory, focusEditor, openingsSoFar } from "./state/document-controller";
import { escapeLeavesConcentration, setConcentrating } from "./state/concentration";
import { reducedMotion } from "./theme/reduced-motion";
import {
  mountDocument,
  openDocument,
  openDocumentBeside,
  refreshLooks,
  reveal,
  setEditorTheme,
  synchronize,
} from "./panels/document";
import { expectDocumentWrite, flushPendingSave } from "./state/document-session";
import { drainDocumentWindows, openCurrentInNewWindow } from "./state/document-windows";
import { mountExplorer } from "./panels/explorer";
import { mountPageIcons } from "./state/page-icons";
import { mountPeople } from "./state/people";
import { mountExternalEditors } from "./state/external-editors";
import { mountDates } from "./state/dates";
import { mountBlocksPreference } from "./state/editor-blocks";
import { mountLinkCards } from "./state/link-cards";
import { mountCraftPreviews } from "./state/craft-previews";
import { mountCraftPhotos } from "./state/craft-photos";
import { closeInDocumentSearch, mountDocSearch } from "./panels/doc-search";
import { mountGraph } from "./panels/graph";
import { mountQuickSwitcher } from "./panels/quick-switcher";
import { mountSearch, searchFor } from "./panels/search";
import { errorText } from "./host/errors";
import { pageName } from "./rules/mirrored";
import { SHELL_WIDTH_LIMITS, type ShellGeometry } from "./state/shell-geometry";
import { configureRail } from "./panels/rail";
import { mountBookmarksPanel } from "./state/bookmarks-ui";
import { mountWorkspacesEvents } from "./state/workspaces-ui";
import { mountShellOwnerCommands } from "./state/shell-commands";
import { hidePreview } from "./state/preview";
import { closeContextMenu } from "./ui/menu";
import { setTooltip } from "./ui/tooltip";
import type { PaneMode, SettingEntry } from "./host/contract";
import { adoptLegacyChrome, writeChrome } from "./state/machine-chrome";
import { applyChromePrefs } from "./state/chrome-prefs";
import { Race } from "./ui/race";
import { mountCloseGuard } from "./state/close-guard";
import { createVaultSession } from "./state/vault-session";
import { newNoteInActiveSpace } from "./state/new-note";
import { creationHost, paletteHost } from "./state/palette-host";
import { FILES_STARTUP, FILES_STARTUP_NOTE, startupCommand, startupNote } from "./state/startup";
import { slowPhase, startupClock, type StartupPhase, type StartupTimes } from "./state/startup-timing";
import { preferredPaneMode } from "./state/pane-mode";
import { setSearchPort } from "./state/search-port";
import { mountWheelTextSize, zoomBy } from "./state/zoom";
import { composingKey } from "./kit/ime";

/// Le impostazioni della macchina che ricordano i due pannelli laterali, e le
/// chiavi `localStorage` dove stavano prima (si adottano una volta).
const SIDE_SETTING = { sidebar: "chrome.sidebar.visible", inspector: "chrome.inspector.visible" } as const;
const LEGACY_SIDE = { sidebar: "fub.layout.sidebar", inspector: "fub.layout.inspector" } as const;
const SIDE_KEYS: ReadonlySet<string> = new Set(Object.values(SIDE_SETTING));
/// Quanti avvisi di sessione si tirano al più: la diagnosi del log più quelli
/// del percorso di disegno sono tre; il resto è margine.
const SESSION_NOTICE_PULLS = 8;

/** Apply machine chrome at boot and after external profile/setting changes.
 * A frame change is intentionally NOT live: native decorations are chosen
 * before webview creation, and the settings panel warns about reopening. */
async function mountMachineChrome(lifetime: Lifetime): Promise<void> {
  let generation = 0;
  let frameAtBoot: string | null = null;
  let toolbarVisible = true;
  const panes = document.getElementById("panes");
  const BARS = ".pane-toolbar, .pane-head";
  const applyToolbar = () => {
    if (!panes) return;
    for (const bar of panes.querySelectorAll<HTMLElement>(BARS)) {
      if (bar.hidden !== !toolbarVisible) bar.hidden = !toolbarVisible;
    }
  };
  // Solo quando arriva una barra: gli altri cambi nei riquadri non le toccano.
  const arrived = (node: Node) => node instanceof Element && (node.matches(BARS) || node.querySelector(BARS) !== null);
  const observer = new MutationObserver((records) => records.some((r) => [...r.addedNodes].some(arrived)) && applyToolbar());
  if (panes) observer.observe(panes, { childList: true, subtree: true });
  lifetime.add(() => { generation++; observer.disconnect(); });
  const apply = (entries: SettingEntry[]) => {
    if (lifetime.closed) return;
    const values = new Map(entries.map((entry) => [entry.spec.key, entry.value]));
    const valid = values.get("chrome.schema") === 1;
    applyRailMachineSettings(entries);
    applySlashSettings(entries);
    applyChromePrefs(entries);
    toolbarVisible = !valid || values.get("chrome.toolbar.visible") !== false;
    applyToolbar();
    // La forma della barra di formato (`editor.toolbar`, o la barra spenta
    // di un Fub di prima).
    applyToolbarForm(toolbarFormOf(entries));
    const app = document.getElementById("app");
    // Il menu «/» nel testo: spento, il «/» è testo.
    if (app) app.dataset["slash"] = values.get("editor.slash") === false ? "off" : "on";
    // La mini-barra: quando c'è, col tasto destro e sul testo scelto.
    const minibar = miniBarModeOf(values.get(MINIBAR_SETTING));
    if (app && app.dataset["minibar"] !== minibar) {
      app.dataset["minibar"] = minibar;
      window.dispatchEvent(new CustomEvent(FORMATBAR_EVENT));
    }
    if (frameAtBoot === null) {
      frameAtBoot = valid && values.get("chrome.frame") === "system" ? "system" : "custom";
      if (platformSupports("nativeWindowControls")) {
        document.getElementById("window-controls")?.toggleAttribute("hidden", frameAtBoot === "system");
      }
    }
  };
  const reread = async () => {
    const current = ++generation;
    try {
      const entries = await settings();
      if (current === generation && !lifetime.closed) apply(entries);
    } catch (error) {
      if (current === generation && !lifetime.closed) notify(t("shell.chrome_failed", { reason: errorText(error) }), "guasto");
    }
  };
  // I due pannelli laterali hanno il loro ascoltatore nella shell adattiva:
  // `apply` non li legge, e rileggere qui a ogni apertura della barra era un
  // giro sul canale dati in più per ogni gesto.
  lifetime.add(onEvent("setting_changed", ({ key }) => {
    if (settingTouches(key, (changed) => (changed.startsWith("chrome.") && !SIDE_KEYS.has(changed))
      || changed === MINIBAR_SETTING || changed === TOOLBAR_SETTING || changed.startsWith("editor.slash"))) void reread();
  }));
  await reread();
}
/// L'ultima forma visibile della barra di formato: dove la riporta il comando
/// del menu Vista quando è nascosta.
let lastVisibleToolbar: ToolbarForm = DEFAULT_TOOLBAR_FORM;

/// Mette la forma della barra sulla finestra: `data-toolbar` per le barre dei
/// riquadri e per la bolla della selezione (`bubbleWanted`), `data-formatbar-off`
/// per la resa. L'evento lo dice a tutte, una volta.
function applyToolbarForm(form: ToolbarForm): void {
  const app = document.getElementById("app");
  if (!app) return;
  if (form !== "nascosta") lastVisibleToolbar = form;
  if (app.dataset["toolbar"] === form) return;
  app.dataset["toolbar"] = form;
  app.toggleAttribute("data-formatbar-off", form === "nascosta");
  window.dispatchEvent(new CustomEvent(FORMATBAR_EVENT));
}

/// Il comando del menu Vista: la barra cambia subito, e la scelta si scrive
/// in `editor.toolbar`. Non riuscita la scrittura, la barra resta com'è ora e
/// lo si dice: alla prossima lettura torna quella scritta.
function toggleToolbar(): void {
  const next = toggledToolbarForm(currentToolbarForm(), lastVisibleToolbar);
  applyToolbarForm(next);
  void writeChrome(TOOLBAR_SETTING, next).catch(() => notify(t("commands.toolbar.not_remembered"), "info"));
}

/// Schermata senza vault e layout adattivo: la shell possiede l'apertura,
/// l'onboarding possiede demo, supporto e recupero. Le due vite si chiudono
/// insieme; il picker di cartella resta registrato soltanto qui.
function mountAdaptiveShell(hooks: VaultProfileHooks): void {
  const life = pageWindowLifetime;
  const layout = document.getElementById("layout");
  const sidebar = document.getElementById("sidebar");
  const inspector = document.getElementById("right-pane");
  const onboarding = document.getElementById("onboarding");
  if (!layout || !sidebar || !inspector || !onboarding) return;
  const openBtn = document.getElementById("onboarding-open");
  const createBtn = document.getElementById("onboarding-create");
  const settingsBtn = document.getElementById("onboarding-settings");
  const status = document.getElementById("onboarding-status");
  const errorBox = document.getElementById("onboarding-error");
  const errorTextEl = document.getElementById("onboarding-error-text");
  const retryBtn = document.getElementById("onboarding-retry");
  const chooseBtn = document.getElementById("onboarding-choose");
  const recentWrap = document.getElementById("onboarding-recent-wrap");
  const recentList = document.getElementById("onboarding-recent");
  const sidebarScrim = document.getElementById("sidebar-scrim");
  const inspectorScrim = document.getElementById("inspector-scrim");
  const divSidebar = document.getElementById("divider-sidebar");
  const divInspector = document.getElementById("divider-inspector");
  // I divisori si trascinano con un puntatore fine: su una shell touch-first
  // restano nascosti anche quando i pannelli sono affiancati.
  const resizable = platformSupports("finePointer");
  let opening = false;
  let lastDir: string | null = null;
  let lastTrigger: HTMLElement | null = null;
  // Preferenze esplicite (L01): mai sovrascritte dall'adattamento. Sono
  // impostazioni della macchina, come il resto della cornice
  // (`state/machine-chrome.ts`); finché non si leggono vale il default,
  // cioè affiancati.
  let sidebarPref: boolean | null = null;
  let inspectorPref: boolean | null = null;
  const hasVault = (): boolean => state.vaultRoot !== "";
  // Lo scrim sta sotto il cassetto e sopra i riquadri: dentro il pannello
  // coprirebbe il pannello stesso, e ogni clic nel cassetto lo chiuderebbe.
  for (const scrim of [sidebarScrim, inspectorScrim]) if (scrim) layout.append(scrim);
  const closeDrawers = (restore = true): void => {
    layout.classList.remove("drawer-sidebar-open", "drawer-inspector-open");
    if (sidebarScrim) sidebarScrim.hidden = true;
    if (inspectorScrim) inspectorScrim.hidden = true;
    if (restore && lastTrigger?.isConnected) lastTrigger.focus();
    lastTrigger = null;
  };
  /// Sotto quale larghezza il pannello non sta più affiancato ed è un cassetto.
  const drawerBelow = (side: SidePanel): number => side === "sidebar" ? 960 : 1200;
  const isDrawer = (side: SidePanel): boolean => globalThis.window.innerWidth < drawerBelow(side);
  // Un solo drawer laterale aperto per volta in modalità compatta (L02).
  // La chiusura ripristina il focus al trigger (C04); Esc chiude (C03).
  // Lo aprono i comandi `shell.sidebar.toggle`/`shell.inspector.toggle`, la
  // rail e chiunque chieda un pannello (`ui/side-panels.ts`).
  const applyAdaptive = (): void => {
    const width = globalThis.window.innerWidth;
    layout.classList.toggle("layout-inspector-overlay", width >= 960 && width < 1200);
    layout.classList.toggle("layout-compact", width < 960);
    // Una preferenza vale per il pannello affiancato; da cassetto il
    // pannello si vede solo se è stato aperto.
    const inspectorOpen = !isDrawer("inspector") && (inspectorPref ?? true);
    const sidebarOpen = !isDrawer("sidebar") && (sidebarPref ?? true);
    sidebar.hidden = !sidebarOpen && !layout.classList.contains("drawer-sidebar-open");
    inspector.hidden = !inspectorOpen && !layout.classList.contains("drawer-inspector-open");
    if (divSidebar) divSidebar.hidden = !resizable || sidebar.hidden;
    if (divInspector) divInspector.hidden = !resizable || inspector.hidden;
    if (width >= 1200) closeDrawers(false);
    else if (width >= 960 && layout.classList.contains("drawer-sidebar-open")) closeDrawers(false);
  };
  const rememberPreference = (side: SidePanel, open: boolean): void => {
    if (side === "sidebar") sidebarPref = open;
    else inspectorPref = open;
    // La preferenza vale per questa sessione anche se la macchina non la ricorda.
    void writeChrome(SIDE_SETTING[side], open).catch(() => notify(t("state.not_remembered"), "info"));
  };
  const sideReads = new Race();
  const readSidePreferences = () => sideReads.last(async (expected) => {
    const entries = await expected(settings().catch(() => null));
    if (!entries) return;
    const values = new Map(entries.map((entry) => [entry.spec.key, entry]));
    if (values.get("chrome.schema")?.value !== 1) return;
    for (const side of ["sidebar", "inspector"] as const) {
      const entry = values.get(SIDE_SETTING[side]);
      if (!entry) continue;
      // Solo «chiuso» era una scelta: «aperto» è il default.
      const legacy = await expected(adoptLegacyChrome(LEGACY_SIDE[side], entry, (raw) => raw === "0" ? false : null));
      const open = legacy ?? entry.value !== false;
      if (side === "sidebar") sidebarPref = open;
      else inspectorPref = open;
    }
    applyAdaptive();
  });
  life.add(() => sideReads.cancel());
  life.add(onEvent("setting_changed", ({ key }) => {
    if (settingTouches(key, (changed) => changed === "chrome.schema" || SIDE_KEYS.has(changed))) {
      void readSidePreferences();
    }
  }));
  void readSidePreferences();
  const openDrawer = (side: SidePanel): void => {
    const panel = side === "sidebar" ? sidebar : inspector;
    const scrim = side === "sidebar" ? sidebarScrim : inspectorScrim;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeDrawers(false);
    lastTrigger = trigger;
    layout.classList.add(`drawer-${side}-open`);
    if (scrim) scrim.hidden = false;
    applyAdaptive();
    if (!panel.contains(document.activeElement)) {
      panel.querySelector<HTMLElement>("input:not([disabled]), [tabindex='0'], button:not([disabled])")?.focus();
    }
  };
  /// Il cassetto aperto, se c'è.
  const openDrawerSide = (): SidePanel | null =>
    layout.classList.contains("drawer-sidebar-open")
      ? "sidebar"
      : layout.classList.contains("drawer-inspector-open") ? "inspector" : null;
  // Il velo è modale: la tastiera non arriva a ciò che copre. Quando il fuoco
  // entra in qualcosa sotto il velo — l'editor di un documento appena scelto
  // nel cassetto, una voce dello schema che porta al suo titolo, il Tab che
  // esce dal cassetto — il cassetto si chiude, con lo stesso moto di Esc, e il
  // fuoco resta dove è andato: non torna al lanciatore. Così, finché il
  // cassetto è aperto, il fuoco sta nel cassetto o sopra il velo (rail,
  // barra, menu, dialoghi), mai nel foglio coperto.
  pageWindowLifetime.listen(document, "focusin", (event: FocusEvent) => {
    const side = openDrawerSide();
    const target = event.target;
    if (!side || !(target instanceof Node) || !layout.contains(target)) return;
    const panel = side === "sidebar" ? sidebar : inspector;
    const divider = side === "sidebar" ? divSidebar : divInspector;
    if (panel.contains(target) || divider?.contains(target) || (target instanceof Element && target.closest("footer.pane-status"))) return;
    closeDrawers(false);
    applyAdaptive();
  });
  /// In concentrazione i pannelli escono di scena per la pelle, non per la
  /// preferenza: il binario resta (come nel prototipo) e chi lo usa, o chiede
  /// un pannello da un comando, esce prima dalla concentrazione, altrimenti
  /// il pannello si aprirebbe sotto un `display: none`.
  const concentrating = (): boolean => document.getElementById("app")?.hasAttribute("data-focus-mode") === true;
  const revealSide = (side: SidePanel): void => {
    if (concentrating()) toggleFocusMode(false);
    if (isDrawer(side)) {
      if (!layout.classList.contains(`drawer-${side}-open`)) openDrawer(side);
      return;
    }
    if ((side === "sidebar" ? sidebar : inspector).hidden) {
      rememberPreference(side, true);
      applyAdaptive();
    }
  };
  life.add(setSidePanelController({
    visible: (side) => !concentrating() && !(side === "sidebar" ? sidebar : inspector).hidden,
    dismiss: (side) => {
      // Chi ha scelto nel cassetto porta il fuoco dove ha scelto: il
      // lanciatore non lo riprende.
      if (openDrawerSide() !== side) return;
      closeDrawers(false);
      applyAdaptive();
    },
    reveal: revealSide,
    toggle: (side) => {
      if (concentrating()) {
        revealSide(side);
        return;
      }
      if (isDrawer(side)) {
        if (layout.classList.contains(`drawer-${side}-open`)) {
          closeDrawers(true);
          applyAdaptive();
        } else {
          openDrawer(side);
        }
        return;
      }
      rememberPreference(side, (side === "sidebar" ? sidebar : inspector).hidden);
      applyAdaptive();
    },
  }));
  pageWindowLifetime.listen(window, "shell:restore-geometry", ((event: CustomEvent<ShellGeometry>) => {
    const geometry = event.detail;
    if (geometry.sidebar?.visible !== undefined) sidebarPref = geometry.sidebar.visible;
    if (geometry.inspector?.visible !== undefined) inspectorPref = geometry.inspector.visible;
    applyAdaptive();
    configureRail(geometry);
    if (geometry.panel) showPanel(geometry.panel);
  }) as EventListener);
  /// Il divisore fra un cassetto e i fogli è il divisore del kit. La misura è
  /// quella del cassetto: la scrive sullo stile del riquadro, e senza stile
  /// vale la variabile della struttura (`--sidebar-w`, `--inspector-w`).
  const mountDivider = (
    divider: HTMLElement | null,
    target: HTMLElement,
    side: "sidebar" | "inspector",
    min: number,
    max: number,
  ): void => {
    if (!divider) return;
    const resize = (px: number): void => {
      const next = `${Math.round(px)}px`;
      target.style.flexBasis = next;
      target.style.width = next;
    };
    const handle = mountSplitter({
      handle: divider,
      orientation: "vertical",
      value: () => target.offsetWidth || min,
      min,
      max,
      // L'ispettore sta dopo la maniglia: andare a destra lo restringe.
      reverse: side === "inspector",
      onInput: resize,
      onCommit: resize,
      onReset: () => {
        target.style.removeProperty("flex-basis");
        target.style.removeProperty("width");
      },
      label: t(side === "sidebar" ? "layout.divider.sidebar" : "layout.divider.inspector"),
      controls: target.id,
      lifetime: pageWindowLifetime,
    });
    // Il cassetto cambia misura anche da solo (finestra, cassetti
    // sovrapposti): la maniglia rilegge.
    const observer = new ResizeObserver(() => handle.sync());
    observer.observe(target);
    pageWindowLifetime.add(() => observer.disconnect());
    pageWindowLifetime.listen(window, "shell:restore-geometry", ((event: CustomEvent<ShellGeometry>) => {
      const width = event.detail[side]?.width;
      if (width === undefined) return;
      resize(Math.min(max, Math.max(min, width)));
      handle.sync();
    }) as EventListener);
  };
  const setOpening = (dir: string | null): void => {
    if (!status) return;
    if (dir) {
      status.hidden = false;
      status.textContent = t("onboarding.opening", { path: dir });
    } else {
      status.hidden = true;
      status.textContent = "";
    }
  };
  const setError = (reason: string | null): void => {
    if (!errorBox || !errorTextEl) return;
    if (!reason) {
      errorBox.hidden = true;
      errorTextEl.textContent = "";
      return;
    }
    errorBox.hidden = false;
    errorTextEl.textContent = reason;
  };
  // Il vault nuovo aperto da «Crea un vault nuovo…» resta dietro il benvenuto
  // finché non ha un profilo (A6): mentre si apre, e mentre si sceglie.
  let holdWelcome = false;
  const syncOnboarding = (): void => {
    const empty = !hasVault() || holdWelcome;
    onboarding.hidden = !empty;
    document.getElementById("panes")?.classList.toggle("onboarding-visible", empty);
    void refreshRecents();
    syncContextAvailability();
  };
  const refreshRecents = async (): Promise<void> => {
    if (!recentWrap || !recentList) return;
    let vaults: Array<{ root: string; name: string; icon?: string | null }> = [];
    try {
      vaults = await api.knownVaults();
    } catch {
      vaults = [];
    }
    if (life.closed) return;
    // Solo se reali da host: mai lista finta (U02).
    recentList.replaceChildren();
    if (vaults.length === 0 || hasVault()) {
      recentWrap.hidden = true;
      return;
    }
    recentWrap.hidden = false;
    for (const vault of vaults.slice(0, 8)) {
      const item = document.createElement("li");
      item.className = "onboarding-recent-item";
      const name = vault.name || vault.root.split(/[\\/]/).filter(Boolean).pop() || vault.root;
      const open = document.createElement("button");
      open.type = "button";
      open.className = "link-button";
      open.textContent = `${vault.icon ?? ""} ${name}`.trim();
      open.setAttribute("aria-label", `${name} — ${vault.root}`);
      open.addEventListener("click", () => void openVaultFlow(vault.root));
      const path = document.createElement("div");
      path.className = "muted";
      path.textContent = vault.root;
      // Un vault spostato o cancellato restava nell'elenco per sempre: qui si
      // toglie dai recenti, e la cartella resta dov'è.
      const forget = document.createElement("button");
      forget.type = "button";
      forget.className = "onboarding-forget";
      forget.textContent = "×";
      forget.setAttribute("aria-label", t("onboarding.recent.forget", { name }));
      setTooltip(forget, t("onboarding.recent.forget.hint"));
      forget.addEventListener("click", () => {
        void api.forgetVault(vault.root).then(
          async () => {
            await refreshRecents();
            // Il bottone premuto non c'è più: il fuoco va al recente che ha
            // preso il suo posto, o all'apertura se l'elenco è finito.
            (recentList.querySelector<HTMLElement>("button") ?? openBtn)?.focus();
          },
          (error: unknown) => notify(errorText(error), "guasto"),
        );
      });
      item.append(open, forget, path);
      recentList.append(item);
    }
  };
  const syncContextAvailability = (): void => {
    // U03: senza contesto vault, Nuova nota/ricerca/grafo non devono sembrare
    // funzionanti; apertura/impostazioni/aiuto sempre disponibili. Solo DOM
    // (aria-disabled + intercetto), mai edit dei pannelli altrui.
    const empty = !hasVault();
    const searchInput = document.getElementById("search-input") as HTMLInputElement | null;
    if (searchInput) {
      searchInput.disabled = empty;
      searchInput.setAttribute("aria-disabled", String(empty));
    }
    const newNote = document.getElementById("new-note");
    if (newNote) {
      newNote.setAttribute("aria-disabled", String(empty));
      (newNote as HTMLButtonElement).disabled = empty;
    }
    // Le view principali nella rail: senza vault non c'è un kernel a cui
    // chiederle.
    for (const view of document.querySelectorAll<HTMLButtonElement>("#views-ribbon .rail-btn-main")) {
      view.disabled = empty;
      view.setAttribute("aria-disabled", String(empty));
    }
    const trigger = document.getElementById("command-search");
    if (trigger) {
      trigger.setAttribute("aria-disabled", String(empty));
      (trigger as HTMLButtonElement).disabled = empty;
    }
  };
  const guardContext = (e: Event): void => {
    if (!hasVault()) {
      e.preventDefault();
      e.stopPropagation();
      syncOnboarding();
    }
  };
  /// `fresh`: la cartella viene da «Crea un vault nuovo…». Se il vault che si
  /// apre è nuovo davvero (vuoto, senza `components.*`), prima di mostrarlo si
  /// chiede il profilo (`askVaultProfile`); altrimenti si apre come sempre.
  const openVaultFlow = async (dir: string, fresh = false): Promise<void> => {
    if (opening || life.closed) return;
    opening = true;
    lastDir = dir;
    setError(null);
    setOpening(dir);
    holdWelcome = fresh;
    try {
      await openVaultPath(dir, () => !life.closed);
      if (life.closed) return;
      setOpening(null);
      const root = state.vaultRoot;
      if (fresh && root && await isNewVault() && !life.closed && state.vaultRoot === root) {
        await askVaultProfile(root, hooks, life);
        if (life.closed) return;
      }
      holdWelcome = false;
      const welcomed = onboarding.contains(document.activeElement);
      syncOnboarding();
      applyAdaptive();
      // Il fuoco era sul benvenuto, che adesso non c'è più: passa al vault.
      if (fresh && welcomed && hasVault()) document.getElementById("panes")?.focus({ preventScroll: true });
    } catch (e) {
      holdWelcome = false;
      if (life.closed) return;
      setOpening(null);
      syncOnboarding();
      setError(errorText(e));
    } finally {
      holdWelcome = false;
      opening = false;
    }
  };
  const onPick = async (title?: string, fresh = false): Promise<void> => {
    if (opening || life.closed) return;
    // Picker annullato = stato invariato (U04): un selettore che torna null
    // non tocca nulla.
    const dir = await pickVaultLocation(title);
    if (!dir || life.closed) return;
    await openVaultFlow(dir, fresh);
  };
  pageWindowLifetime.listen(globalThis.window, "resize", applyAdaptive);
  pageWindowLifetime.listen(document, "keydown", (e: KeyboardEvent) => {
    // Un Esc già gestito (il menu o il dialogo sopra il cassetto, che lo
    // chiudono in cattura con `preventDefault`) chiude solo loro: il cassetto
    // aspetta il prossimo.
    if (e.key === "Escape" && !e.defaultPrevented && !composingKey(e)) {
      if (layout.classList.contains("drawer-sidebar-open") || layout.classList.contains("drawer-inspector-open")) {
        e.preventDefault();
        closeDrawers(true);
        applyAdaptive();
      }
    }
  });
  if (sidebarScrim) pageWindowLifetime.listen(sidebarScrim, "click", () => { closeDrawers(true); applyAdaptive(); });
  if (inspectorScrim) pageWindowLifetime.listen(inspectorScrim, "click", () => { closeDrawers(true); applyAdaptive(); });
  if (resizable) {
    mountDivider(divSidebar, sidebar, "sidebar", ...SHELL_WIDTH_LIMITS.sidebar);
    mountDivider(divInspector, inspector, "inspector", ...SHELL_WIDTH_LIMITS.inspector);
  }
  if (openBtn) pageWindowLifetime.listen(openBtn, "click", () => void onPick());
  // Un vault nuovo è una cartella vuota aperta come vault: il selettore di
  // sistema sa già crearne una, qui gli si dice che è quello che si vuole.
  if (createBtn) pageWindowLifetime.listen(createBtn, "click", () => void onPick(t("onboarding.create.title"), true));
  if (chooseBtn) pageWindowLifetime.listen(chooseBtn, "click", () => void onPick());
  if (retryBtn)
    pageWindowLifetime.listen(retryBtn, "click", () => {
      if (lastDir) void openVaultFlow(lastDir);
      else void onPick();
    });
  if (settingsBtn)
    pageWindowLifetime.listen(settingsBtn, "click", () =>
      document.getElementById("open-settings")?.click(),
    );
  // Delegato sulla rail: i bottoni delle view principali nascono e muoiono a
  // ogni giro di `syncRail`, la rail resta.
  const ribbon = document.getElementById("views-ribbon");
  if (ribbon) {
    pageWindowLifetime.listen(ribbon, "click", (event) => {
      if ((event.target as Element | null)?.closest?.(".rail-btn-main")) guardContext(event);
    }, { capture: true });
  }
  const searchInput = document.getElementById("search-input");
  if (searchInput) pageWindowLifetime.listen(searchInput, "click", guardContext, { capture: true });
  // Solo la shell apre i vault e sceglie cartelle: onboarding si iscrive una
  // volta alla stessa vita di pagina, senza un secondo listener sul picker.
  const showEmptyVault = async (): Promise<void> => {
    if (life.closed) return;
    state.vaultRoot = "";
    showVaultName("");
    // La barra del vault lasciato resta sua, per quando ci si torna (R07).
    enterVaultPanel("");
    await loadLayout(preferredPaneMode());
    if (life.closed) return;
    await synchronize();
    if (life.closed) return;
    emit("vault", "");
  };
  mountOnboarding({
    // La demo: il vault di prima resta aperto nell'host, perché chiudendo la
    // demo l'host lo rende di nuovo corrente.
    openPath: async (path) => {
      await openVaultPath(path, () => !life.closed, true, true);
      if (life.closed) return;
      syncOnboarding();
      applyAdaptive();
    },
    prepareSwitch: async () => {
      if (life.closed) return false;
      if (!await drainDocumentWindows()) return false;
      const pending = await flushPendingSave();
      if (pending.length === 0) return true;
      notify(t("demo.unsaved", { files: pending.join(", ") }), "guasto");
      return false;
    },
    isOpening: () => opening,
    currentVault: () => state.vaultRoot,
    returnTo: async (path) => {
      if (path) {
        if (life.closed) return;
        try {
          await openVaultPath(path, () => !life.closed, true);
        } catch (error) {
          await showEmptyVault();
          throw error;
        }
      } else {
        await showEmptyVault();
      }
      if (life.closed) return;
      syncOnboarding();
      applyAdaptive();
    },
  }, pageWindowLifetime);
  // I `fub://` del sistema: aprire un altro vault passa dallo stesso flusso del
  // pulsante, e un vault che non si è aperto ferma il collegamento invece di
  // eseguirlo in quello di prima.
  mountIncomingLinks(pageWindowLifetime, {
    confirm,
    notify,
    openVault: async (root) => {
      await openVaultFlow(root);
      return !life.closed && state.vaultRoot === root;
    },
    open: async (note, heading, block, place) => {
      const target = await resolvedReference({ kind: "wiki", value: { page: note, heading, block } });
      if (!target) return false;
      if (place === "window") await openCurrentInNewWindow(target.doc);
      else if (place === "here") await openDocument(target.doc);
      else await openDocumentBeside(target.doc, place);
      if (target.at && place !== "window") await reveal(target.doc, { span: target.at.span });
      return true;
    },
    search: (query) => {
      revealSidePanel("sidebar");
      showPanel("search");
      searchFor(query);
    },
    chooseVault: () => void pickVault(),
    show: (doc) => openDocument(doc),
    allowed: async () => {
      try {
        const entry = (await settings()).find((item) => item.spec.key === URI_ALLOWED);
        return Array.isArray(entry?.value) ? entry.value : [];
      } catch {
        // Senza impostazioni si chiede: è la risposta che non scrive.
        return [];
      }
    },
  });
  // Il visore web: il consenso per sito, la barra e il salvataggio come nota.
  mountWebViewer(pageWindowLifetime, document.body, {
    confirm,
    notify,
    show: (doc) => openDocument(doc),
    openExternal: (url) => { window.open(url, "_blank", "noopener,noreferrer"); },
  });
  applyAdaptive();
  syncOnboarding();
  pageWindowLifetime.add(on("vault", () => syncOnboarding()));
  pageWindowLifetime.add(on("vault", () => applyAdaptive()));
  pageWindowLifetime.add(on("active-doc", () => drawWindowTitle()));
  void refreshRecents();
}

const vaultPathEl = $("#vault-path");

/// I comandi delle modalità, col contesto che scelgono.
const MODE_COMMANDS: Partial<Record<string, PaneMode>> = {
  "shell.mode.live": "live_preview",
  "shell.mode.source": "source",
  "shell.mode.reading": "reading",
};

function folderName(root: string): string {
  return root.split(/[\\/]/).filter(Boolean).pop() ?? root;
}

/// L'icona scelta per il vault sta nel suo posto accanto al nome, al posto del
/// quadratino di colore: un segno solo, non due.
function showVaultIcon(icon: string): void {
  const el = document.getElementById("vault-chip-icon");
  if (el) el.textContent = icon;
}

/// La barra del titolo mostrava il percorso assoluto, che in una finestra
/// stretta si taglia proprio dove sta il nome.
///
/// Il nome con cui si riconosce il vault aperto — quello scelto nel registro
/// dei vault, altrimenti la cartella — va nello store (`state.vaultName`), che
/// lo annuncia: la testata dei fogli lo porta in testa al percorso. Il percorso
/// intero resta nel suggerimento.
function showVaultName(root: string): void {
  setVaultName(root ? folderName(root) : "");
  vaultPathEl.textContent = state.vaultName;
  showVaultIcon("");
  setTooltip(vaultPathEl, root);
  drawWindowTitle();
  if (!root) return;
  void api.knownVaults().then((known) => {
    if (state.vaultRoot !== root) return;
    const entry = known.find((vault) => vault.root === root);
    if (entry?.name) setVaultName(entry.name);
    vaultPathEl.textContent = state.vaultName;
    showVaultIcon(entry?.icon ?? "");
    drawWindowTitle();
  }).catch(() => {});
}

/// Il titolo della finestra: la nota, il vault, l'app. È ciò che si legge
/// nella barra delle applicazioni e passando da una finestra all'altra.
function drawWindowTitle(): void {
  const doc = state.currentDoc;
  const note = doc ? pageName(doc) : null;
  const title = [note, state.vaultName || null, "Fub"].filter((part): part is string => !!part).join(" — ");
  if (document.title === title) return;
  document.title = title;
  // Dentro una promessa: il titolo nativo non deve poter interrompere chi
  // l'ha chiesto (l'apertura di un vault), nemmeno lanciando in sincrono.
  void Promise.resolve().then(() => nativeWindow.setTitle(title)).catch(() => {});
}

/// Gli ascolti globali vivono fino allo smontaggio di questa finestra. Un
/// remount apre una Lifetime nuova; ogni callback asincrona del montaggio
/// precedente verifica il proprio epoch prima di disegnare.
let pageWindowLifetime = openLifetime();
let pageEpoch = 0;
let mounted: Promise<Teardown> | null = null;

/// Porta sui bottoni della titlebar l'accordo efficace del comando, scritto
/// come si preme: dentro il campo di ricerca, e nel tooltip della palette.
function refreshTitlebarShortcuts(): void {
  refreshRailShortcuts();
  const binding = (id: string): string =>
    displayBinding(allCommands().find((entry) => entry.id === id)?.binding ?? null);
  const key = document.getElementById("command-search-key");
  if (key instanceof HTMLElement) {
    key.textContent = binding("shell.panel.search");
    key.hidden = key.textContent === "";
  }
  const palette = document.getElementById("open-palette");
  if (palette instanceof HTMLElement) {
    const chord = binding("shell.palette");
    setTooltip(palette, chord === "" ? t("commands.palette") : `${t("commands.palette")} (${chord})`);
  }
}

async function init(): Promise<Teardown> {
  const lifetime = pageWindowLifetime;
  const epoch = pageEpoch;
  const teardown: Teardown = () => {
    if (lifetime.closed) return;
    pageEpoch++;
    lifetime.close();
  };
  const alive = (): boolean => !lifetime.closed && pageEpoch === epoch;
  const clock = startupClock(() => performance.now());
  clock.mark("page");
  fase("finestra");
  // Il tema **per primo**, e prima di qualunque cosa disegni (§12.4): applica
  // subito l'ultima scelta nota, così il primo fotogramma è già nella luce
  // giusta invece di correggersi mezzo secondo dopo. La preferenza di moto si
  // legge nello stesso punto di avvio, prima che un grafo possa montarsi. Va prima di
  // `mountDocument` anche per una ragione meno cosmetica: l'editor nasce col
  // tema che trova sulla radice, e nascere col tema sbagliato vorrebbe dire
  // riconfigurarlo subito dopo.
  reducedMotion();
  mountTheme(pageWindowLifetime, setEditorTheme);
  // L'aspetto del contenuto segue l'impostazione e il contrasto, che il tema
  // rilegge: la classe `look-*` di ogni riquadro si ridice.
  pageWindowLifetime.add(onContentLookChange(refreshLooks));
  mountWheelTextSize(pageWindowLifetime);

  // Le stringhe accanto al tema, e per la stessa ragione (§12.4): sono le due
  // cose che vanno applicate **prima** che qualcosa disegni, o il primo
  // fotogramma è nella luce sbagliata e nella lingua sbagliata, e si corregge
  // sotto gli occhi di chi guarda. Qui si riempie anche il testo fermo di
  // `index.html`, che fino a questa riga è la lingua di ripiego scritto nel
  // file.
  //
  // Ciò che passa di qui è **ciò che nessun altro sa rifare**: i pannelli, che
  // hanno tutti un `render` e un registro che sa chiamarli. Chi disegna testo
  // fuori dai pannelli — i due pulsanti della barra di stato, il titolo dello
  // spazio — si iscrive da sé con `onLanguage`, invece di allungare un elenco qui
  // che si scopre incompleto solo cambiando lingua.
  pageWindowLifetime.add(mountStrings(() => void refreshAllPanels()));
  await mountMachineChrome(pageWindowLifetime);
  if (!alive()) return teardown;

  // La titlebar custom (§Fase 2): i controlli finestra e il doppio click.
  // Va dopo `mountStrings` perché i suoi aria-label seguono la lingua, e
  // prima dei pannelli perché è il chrome — la cornice che c'è prima del
  // contenuto.
  mountTitlebar(pageWindowLifetime);
  mountWebviewFocusMonitor(pageWindowLifetime);
  // Un dito apre i menu contestuali con la pressione lunga: gli stessi del
  // tasto destro, senza che ogni menu debba saperlo.
  mountLongPressMenus(pageWindowLifetime);
  // Dove Fub non ha un menu, il tasto destro non apre quello della WebView.
  mountSystemMenuGuard(pageWindowLifetime);
  // Su Linux il tasto destro apre i menu alla pressione: il suo rilascio non
  // li chiude e non sceglie la voce sotto il puntatore.
  mountMenuRelease(pageWindowLifetime);
  // La sonda delle prestazioni, se l'impostazione di macchina la vuole: presto,
  // perché l'avvio a freddo si misura fino alla prima nota.
  mountPerfProbe(pageWindowLifetime);
  registerMermaidRenderer();
  // Una Base da file incorporata scrive il suo `.base` come una aperta:
  // salva prima e annuncia la scrittura.
  registerBaseRenderer((doc) => openDocument(doc), { flush: flushPendingSave, expect: expectDocumentWrite });
  // I tre collegamenti iniettati, e la ragione per cui lo sono: il pannello del
  // documento mostra l'anteprima (in Lettura) e l'anteprima apre i documenti;
  // il pannello del documento manda a cercare un tag e la ricerca apre i
  // documenti; il grafo apre la nota di un nodo. In tutti i casi importarsi a
  // vicenda sarebbe un ciclo, e in un bundle ESM un ciclo è un `undefined`
  // all'avvio che non dice da dove viene. È la stessa forma con cui i tre
  // moduli dell'editor ricevono il mondo.
  // Un tag cliccato si cerca con la sintassi della barra (`tag:nome`), la
  // stessa che scriverebbe chi cerca a mano: sotto-tag compresi.
  mountDocument(pageWindowLifetime, {
    searchTag: (tag) => searchFor(/[\s"()[\]]/.test(tag) ? `tag:"${tag.replace(/"/g, "")}"` : `tag:${tag}`),
    // Un pulsante della barra che non è un'azione dell'editor si esegue come
    // lo eseguirebbe la tastiera: stessa voce, stessa palette per i parametri.
    runCommand: (id) => {
      const entry = allCommands().find((e) => e.id === id);
      if (entry) startCommand(entry, paletteHost);
    },
    openSettings: (key) => void openSettingsAt(key),
  });

  // Subito dopo il pannello del documento, perché è il suo testo che protegge, e
  // **prima** del vault: il ritardo del salvataggio comincia a correre alla
  // prima battuta, e un ascoltatore montato in fondo all'avvio sarebbe iscritto
  // dopo l'unico momento in cui non serve. Non si attende — la promessa è
  // l'iscrizione, non la chiusura — ma non è nemmeno buttata: un `catch` che
  // dice cosa non c'è, perché una finestra che chiudendo perde l'ultima battuta
  // non lo racconta a nessuno.
  const closeGuard = mountCloseGuard({ notify });
  lifetime.listen(window, "pagehide", teardown, { once: true });
  pageWindowLifetime.add(closeGuard);

  // L'host dei pannelli per primo: da qui in poi ogni pannello — nativo o
  // dichiarato dal backend — si presenta al registro invece di iscriversi da
  // sé agli eventi, ed è l'host a decidere quando ridisegnarlo (§1.2).
  mountPanelHost(pageWindowLifetime);
  // L'invito a ridisegnare che arriva da un provider (§2.5): sta accanto
  // all'host dei pannelli perché è l'altra metà della stessa domanda — quando
  // una view è invecchiata. Una la dichiara la view (`refresh`/`follows`),
  // l'altra la dice il provider quando ha finito qualcosa che il vault non
  // vede.
  mountViewInvalidation(pageWindowLifetime);
  // Le icone delle pagine prima dell'esplora: la sua prima lista le trova già.
  mountPageIcons(pageWindowLifetime);
  mountPeople(pageWindowLifetime);
  mountDates(pageWindowLifetime);
  // `editor.blocks` prima della prima nota: si monta già nello stato giusto.
  mountBlocksPreference(pageWindowLifetime);
  mountLinkCards(pageWindowLifetime);
  mountCraftPreviews(pageWindowLifetime);
  // Le app Craft installate, per il sottomenu «Apri con un'altra app».
  mountExternalEditors(pageWindowLifetime);
  mountCraftPhotos(pageWindowLifetime);
  mountExplorer(pageWindowLifetime);
  mountLinkPreview(pageWindowLifetime);
  mountBookmarksPanel(pageWindowLifetime);
  mountWorkspacesEvents(pageWindowLifetime);
  mountShellOwnerCommands();
  pageWindowLifetime.add(hidePreview);
  // La ricerca **dentro** la nota aperta (§21.4): stesso motore della casella
  // del vault, raggio ristretto al documento col fuoco. È un comando e non un
  // pannello, quindi qui basta dichiararlo.
  mountDocSearch();
  mountSearch(pageWindowLifetime);
  // La ricerca come porta: intenti e segnalibri la chiedono senza conoscere
  // il pannello, che è di questa shell.
  pageWindowLifetime.add(setSearchPort({ searchFor }));
  pageWindowLifetime.add(mountQuickSwitcher(async (doc, mode) => {
    if (mode === "window") {
      await openCurrentInNewWindow(doc);
      return;
    }
    if (mode === "split") {
      const parent = paneLayout.focus;
      const added = splitPane(parent, "row");
      if (!added) return;
      try {
        await openDocument(doc, { gesture: true });
      } catch (error) {
        closePane(added);
        throw error;
      }
      return;
    }
    // Scegliere nel passaggio veloce è un gesto: la scheda che nasce lo sa.
    await openDocument(doc, { gesture: true });
  }));
  pageWindowLifetime.add(closeCommandPalette);
  pageWindowLifetime.add(closeInDocumentSearch);
  pageWindowLifetime.add(closeContextMenu);
  // La rail (§Fase 2): le icone shell a sinistra — Note, Cerca — sempre
  // visibili. Le view dichiarate (principali e `left_sidebar`) si aggiungono
  // dopo, a ogni apertura di vault, con `syncRail()`.
  pageWindowLifetime.add(mountRail());
  mountGraph(pageWindowLifetime);
  // Le due superfici della barra di stato (§10.3): cosa sta girando, e cosa è
  // stato detto. Il centro attività si iscrive agli eventi del kernel, quindi
  // va montato prima che il router parta.
  mountNotifications(pageWindowLifetime);
  mountActivity(pageWindowLifetime);
  // I promemoria passati, quando il vault si apre e il suo indice è pronto
  // (T36), e il permesso delle notifiche per la pastiglia nella nota.
  mountReminders(pageWindowLifetime, hostRemindersPort((doc, at) => void reveal(doc, { span: { start: at, end: at } }).catch(() => {})));
  // La tastiera rilegge gli accordi quando una scorciatoia cambia (§18.2): anche
  // lei si iscrive a `setting_changed`, quindi anche lei prima del router.
  mountKeyOverrides(pageWindowLifetime);
  // Il pannello delle impostazioni (§11.1): il form lo genera lui dallo schema
  // che i componenti dichiarano, e da lì passano anche i componenti da
  // accendere e i vault conosciuti. Va montato prima del router, come il centro
  // attività: si iscrive a `setting_changed`.
  // Riscopre view e comandi dopo che un componente si è acceso o spento.
  const reloadProvider = async (): Promise<void> => {
    await Promise.all([mountDeclaredViews(pageWindowLifetime), loadCommandSpecs()]);
    if (!alive()) return;
    syncRail();
  };
  mountSettings({ openVault: openVaultPath, reloadProvider }, pageWindowLifetime, {
    shellTab: { register: registerShellTab, open: openShellTab, close: closeShellTab },
  });

  pageWindowLifetime.listen($("#open-vault"), "click", () => void pickVault());

  // I due comandi che sono **di qui e di nessun pannello**: aprire un vault e
  // aprire la palette. Come ogni altro pannello, questo file dichiara i propri
  // (§18.2) invece di tenere l'elenco di tutti.
  //
  // Che la palette sia un comando come gli altri non è una civetteria: fino a
  // ieri il suo `Mod-Shift-p` era l'unica combinazione cablata dentro il
  // `keydown`, cioè l'unica che non compariva da nessuna parte e che nessuno
  // poteva scoprire senza leggere questo file.
  registerShellCommand({
    id: "shell.vault.open",
    title: "commands.vault.open",
    description: "commands.vault.open.desc",
    layer: "global",
    run: () => void pickVault(),
  });
  registerShellCommand({
    id: "shell.palette",
    title: "commands.palette",
    description: "commands.palette.desc",
    layer: "global",
    run: () => void openCommandPalette(paletteHost),
  });
  mountSidebarCommands();
  registerShellCommand({
    id: "shell.sidebar.toggle",
    title: "commands.sidebar.toggle",
    description: "commands.sidebar.toggle.desc",
    layer: "global",
    run: () => toggleSidePanel("sidebar"),
  });
  registerShellCommand({
    id: "shell.inspector.toggle",
    title: "commands.inspector.toggle",
    description: "commands.inspector.toggle.desc",
    layer: "global",
    run: () => toggleSidePanel("inspector"),
  });
  registerShellCommand({
    id: "shell.settings",
    title: "commands.settings",
    description: "commands.settings.desc",
    layer: "global",
    run: () => document.getElementById("open-settings")?.click(),
  });
  registerShellCommand({
    id: "shell.note.new",
    title: "commands.note.new",
    description: "commands.note.new.desc",
    layer: "global",
    available: () => state.vaultRoot !== "",
    run: () => void newNoteInActiveSpace(),
    covers: "note.create", // lo stesso gesto del kernel: nella palette resta questo
  });
  registerShellCommand({
    id: "shell.draw.import",
    title: "commands.draw.import",
    description: "commands.draw.import.desc",
    layer: "global",
    available: () => canImportDrawing(),
    run: () => void pickDrawingImport(),
  });
  registerShellCommand({
    id: "shell.zoom.in",
    title: "commands.zoom.in",
    description: "commands.zoom.in.desc",
    layer: "global",
    run: () => void zoomBy(1),
  });
  registerShellCommand({
    id: "shell.zoom.out",
    title: "commands.zoom.out",
    description: "commands.zoom.out.desc",
    layer: "global",
    run: () => void zoomBy(-1),
  });
  registerShellCommand({
    id: "shell.zoom.reset",
    title: "commands.zoom.reset",
    description: "commands.zoom.reset.desc",
    layer: "global",
    run: () => void zoomBy(0),
  });
  registerShellCommand({
    id: "shell.focus.toggle",
    title: "commands.focus.toggle",
    description: "commands.focus.toggle.desc",
    layer: "global",
    run: () => toggleFocusMode(),
  });
  registerShellCommand({
    id: "shell.toolbar.toggle",
    title: "commands.toolbar.toggle",
    description: "commands.toolbar.toggle.desc",
    layer: "global",
    run: () => toggleToolbar(),
  });
  mountConcentration(pageWindowLifetime);

  // La menubar applicativa (§Fase 2): cinque voci che invocano i comandi
  // di shell già registrati. Il menu non registra niente: legge il
  // registro, e `main.ts` gli inietta `run(id)` che risolve l'entry e la
  // esegue come farebbe la tastiera.
  pageWindowLifetime.add(mountAppMenu({
    run: (id) => {
      const entry = allCommands().find((e) => e.id === id);
      if (entry) startCommand(entry, paletteHost);
    },
    has: (id) => allCommands().some((e) => e.id === id),
    // Le tre modalità sono una scelta: si spunta quella del foglio a fuoco.
    choice: (id) => {
      const context = MODE_COMMANDS[id];
      const current = context ? focusedContextMode() : undefined;
      return context && current ? { choice: "radio", checked: current === context } : undefined;
    },
    // «Cambia luce» dice verso quale luce si va.
    label: (id) =>
      id === "shell.light.toggle" ? t(currentTheme() === "dark" ? "frame.light.to_light" : "frame.light.to_dark") : undefined,
    // Letta a ogni apertura del menu: una scorciatoia rimappata si vede subito.
    shortcut: (id) => displayBinding(allCommands().find((e) => e.id === id)?.binding ?? null),
    // Le stesse view principali che la palette elenca, con la stessa frase.
    views: () => primaryViews().filter(opensWithoutParams).map((spec) => ({
      label: t("palette.open_view", { title: spec.title }),
      run: () => openPrimaryView(spec.id),
    })),
    // «Nuovo ▸»: l'elenco del «+» dell'albero (S34), dove nasce col gesto diretto.
    creations: () => newEntries().map((entry) => (entry.kind === "note" ? { ...entry, echoes: true } : entry)),
    // «Importa disegno…» dopo «Nuovo ▸», se il kernel ha il comando.
    imports: () => (canImportDrawing() ? [{ label: t("menu.file.import_drawing"), run: () => void pickDrawingImport() }] : []),
    vault: vaultGestures,
  }));
  refreshTitlebarShortcuts();
  pageWindowLifetime.add(onLanguage(refreshTitlebarShortcuts));

  // Il trigger di ricerca nella titlebar: fa focus su `#search-input`, che è
  // la ricerca onesta — già lì, già cablata — e non una palette travestita.
  // Il suggerimento mostra l'accordo di `shell.panel.search`, per chi cerca un comando.
  pageWindowLifetime.listen($("#command-search"), "click", () => {
    // La ricerca sta nella barra laterale: se è chiusa (o è un cassetto) si
    // apre prima, o il fuoco finirebbe su un campo che non si vede.
    revealSidePanel("sidebar");
    showPanel("search");
    $("#search-input").focus();
  });
  pageWindowLifetime.listen($("#open-palette"), "click", () =>
    void openCommandPalette(paletteHost),
  );

  // La tastiera, in un punto solo, e su **un registro solo**: i comandi del
  // kernel e quelli della shell, con l'accordo efficace di ognuno — quello che
  // l'utente ha scelto, o quello dichiarato. La shell non cabla nessuna
  // combinazione: se un domani un plugin dichiara `Mod-Shift-t`, o `Mod-k d`,
  // funziona senza toccare questo file. Cos'è un accordo e quando è finito lo
  // sa `ui/keyboard.ts`, che è il posto in cui una sequenza a metà ha un tempo
  // e una via d'uscita (§18.2).
  // Col fuoco fuori dal foglio, i riquadri dei documenti e l'ispettore sono
  // legati al documento attivo: da lì Ctrl+Z annulla nella sua superficie
  // (`ui/off-sheet-keys.ts`).
  mountKeyboard(pageWindowLifetime, (entry) => startCommand(entry, paletteHost), {
    owns: (target) => target.closest(".pane, #right-pane") !== null,
    history: focusedDocumentHistory,
  });
  // Le porte di creazione dei pannelli (menu di una cartella, riquadro vuoto)
  // non importano la palette: quando un comando non ha un modulo proprio, la
  // fanno partire da qui.
  pageWindowLifetime.add(registerCommandStarter((entry, prefill) => startCommand(entry, paletteHost, prefill)));
  // «Nuovo disegno» si compila guardando i modelli: la galleria sostituisce il
  // modulo generico della palette, e il suo codice arriva la prima volta che
  // serve. Vale anche per la shell mobile, che parte da questa.
  pageWindowLifetime.add(
    registerCommandForm(NEW_DRAWING, (prefill) => {
      void import("./editors/spatial/templates/gallery")
        .then((module) => module.openGallery(prefill, creationHost))
        .catch((error: unknown) => {
          const command = state.commandSpecs.find((spec) => spec.id === NEW_DRAWING)?.title ?? NEW_DRAWING;
          notify(t("commands.failed", { command, reason: errorText(error) }), "guasto");
        });
    }),
  );
  // «Esporta…» ha la sua finestra: formato, cartella, opzioni e destinazione,
  // e l'esito con gli avvisi resta lì.
  pageWindowLifetime.add(
    registerCommandForm(VAULT_EXPORT, (prefill) => openVaultExport(prefill, paletteHost)),
  );
  // «Importa note…»: anteprima, commit e rollback dei comandi `import.*`.
  pageWindowLifetime.add(
    registerCommandForm(IMPORT_PREPARE, (prefill) => openNoteImport(prefill, paletteHost)),
  );
  // «Importa disegno» legge il file e prepara il disegno nella sua finestra,
  // che arriva coi lettori dei due programmi la prima volta che serve.
  pageWindowLifetime.add(
    registerDrawingImport((from) => {
      void import("./editors/spatial/import/dialog")
        .then((module) => module.openImport(from, creationHost))
        .catch((error: unknown) => {
          notify(t("commands.failed", { command: t("commands.draw.import"), reason: errorText(error) }), "guasto");
        });
    }),
  );

  listenForFailures(pageWindowLifetime);
  listenForRenderingNotices(pageWindowLifetime);
  // Un rifiuto che nessuno ha raccolto è un guasto che nessuno vedrebbe: la
  // console della webview in un'app impacchettata non si apre.
  pageWindowLifetime.listen(window, "unhandledrejection", (event: PromiseRejectionEvent) => {
    notify(t("app.unexpected", { reason: errorText(event.reason) }), "guasto");
  });

  const stopRouter = await startKernelRouter();
  if (!alive()) {
    stopRouter();
    return teardown;
  }
  pageWindowLifetime.add(stopRouter);

  // L'avviso di sessione (§25.5): la diagnosi «la cartella di configurazione
  // non si può scrivere» nasce all'avvio del backend, quando nessun ascoltatore
  // esiste ancora — una spinta sarebbe emessa nel vuoto. Si tira adesso, col
  // router in piedi, e si consegna come un evento qualunque: l'ordine dell'IPC
  // garantisce che `listenForFailures` — iscritta prima del router — sia già
  // lì a riceverlo.
  //
  // Dopo la diagnosi vengono gli altri avvisi nati prima della shell (il
  // percorso di disegno, `ui/rendering-notice.ts`), uno per tiraggio: si tira
  // finché la risposta è vuota, con un tetto per non girare all'infinito su
  // un host che sbaglia.
  for (let pulls = 0; pulls < SESSION_NOTICE_PULLS; pulls += 1) {
    const notice = await api.sessionNotice();
    if (!alive()) return teardown;
    if (!notice) break;
    forwardNotice(notice);
  }

  // Il locale del sistema (§12.3), **prima** di aprire il vault: da qui in poi
  // ogni `render_view` lo trova già pubblicato, invece di disegnare il primo
  // giro con la lingua indeterminata e correggersi dopo. Chi lo cambia da fuori
  // — impostazioni del sistema, ora legale — se ne accorge al ritorno del
  // focus, e allora si ridisegna ciò che è appeso al contesto.
  mountLocale(pageWindowLifetime, () => {
    if (!alive()) return;
    // Il rimontaggio toglie dalla rail i bottoni delle view dichiarate: la
    // rail li rifà, coi titoli nella lingua nuova.
    void mountDeclaredViews(pageWindowLifetime).then(() => {
      if (alive()) syncRail();
    });
  });

  // Gli accordi riconfigurati, **prima** di sapere se un vault c'è (§16.3).
  // Quelli dei comandi di shell vivono nella macchina e non nel vault, quindi
  // esistono anche adesso: senza questa riga la finestra vuota risponderebbe
  // solo agli accordi dichiarati, cioè chi ha rimappato «Apri un vault»
  // troverebbe la sua combinazione muta esattamente nella schermata in cui
  // serve. Con un vault aperto la riga dopo la rifà, e costa una domanda.
  await loadKeyOverrides();
  if (!alive()) return teardown;
  refreshTitlebarShortcuts();
  clock.mark("shell");
  // La shell è in piedi: da qui un'attesa lunga è il vault, non un guasto.
  pronta();

  const initial = await api.initialVault();
  if (!alive()) return teardown;
  // Chi apre un vault ripristina anche la sua disposizione (§1.2): è là dentro
  // che si sa quale fosse. Senza vault iniziale si disegna comunque il layout di
  // default, perché la finestra vuota deve essere in uno stato coerente — un
  // riquadro, vuoto, col fuoco — e non in nessuno stato.
  // La shell adattiva (P2) si monta prima di sapere se un vault c'è: mostra
  // l'onboarding a vault vuoto e applica i breakpoint, senza toccare l'ordine
  // di apertura qui sotto.
  // La schermata del profilo di un vault nuovo riscopre i provider come la
  // pagina «Componenti».
  mountAdaptiveShell({ reloadProvider });
  if (initial) {
    // Il nome che la barra mostrerà per primo: la cartella.
    fase("vault", folderName(initial));
    await openInitialVault(initial, alive);
  }
  else await synchronize();
  if (!alive()) return teardown;
  // Senza un vault iniziale l'avvio finisce nella scelta, che aspetta chi
  // sceglie: non c'è niente di lento da dire. Nemmeno sotto il server di
  // sviluppo, che trasforma i moduli alla prima richiesta: lì la pagina è
  // lenta per lui, non per chi userà l'app.
  if (initial && !import.meta.env.DEV) {
    clock.mark("vault");
    reportSlowStartup(clock.times());
  }
  // L'avviso di una ricarica voluta (un ripristino da snapshot): la finestra
  // che lo ha chiesto non c'è più per dirlo.
  const reloaded = takeNoticeAfterReload();
  if (reloaded) notify(reloaded);
  return teardown;
}

const STARTUP_PHASE: Record<StartupPhase, Key> = {
  page: "app.startup_phase.page",
  shell: "app.startup_phase.shell",
  vault: "app.startup_phase.vault",
};

/// Un avvio lento si dice, col tratto che è durato di più; i tempi di ogni
/// tratto si copiano per chi deve capire perché.
function reportSlowStartup(times: StartupTimes): void {
  const slowest = slowPhase(times);
  if (!slowest) return;
  const format = new Intl.NumberFormat(resolvedLanguage(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const seconds = (ms: number) => format.format(ms / 1000);
  const report = [
    ...times.phases.map(({ phase, ms }) => `${t(STARTUP_PHASE[phase])}: ${seconds(ms)} s`),
    `${t("app.slow_startup.total")}: ${seconds(times.total)} s`,
  ].join("\n");
  notify(t("app.slow_startup", { seconds: seconds(times.total), phase: t(STARTUP_PHASE[slowest]) }), "info", {
    label: t("app.slow_startup.copy"),
    run: () => void writeClipboardText(report).then(
      () => notify(t("app.slow_startup.copied"), "info"),
      () => notify(t("tabmenu.copy_failed"), "guasto"),
    ),
  });
}

/// L'ultimo vault, all'avvio. Se non si apre — un altro Fub lo tiene, il
/// disco non risponde — la finestra non è un guasto: dice perché e mostra la
/// scelta del vault, come al primo avvio. Prima l'errore chiudeva la vita della
/// pagina, e l'unica via d'uscita era riavviare.
async function openInitialVault(path: string, alive: () => boolean): Promise<void> {
  try {
    await openVaultPath(path, alive);
  } catch (error) {
    if (!alive()) return;
    notify(t("app.initial_vault_failed", { path, reason: errorText(error) }), "guasto");
    await synchronize();
    return;
  }
  // Soltanto all'avvio: cambiare vault riprende le sue schede e basta.
  await openAtStartup(alive).catch((error: unknown) => {
    if (alive()) notify(errorText(error), "guasto");
  });
}

/// Apre ciò che `files.startup` chiede, se il comando è nel registro: senza la
/// feature dei modelli la nota del giorno non c'è, e resta la sessione.
async function openAtStartup(alive: () => boolean): Promise<void> {
  // Un documento aperto mentre si legge la scelta è più nuovo di lei: la nota
  // d'avvio non lo scavalca.
  const decided = openingsSoFar();
  const entries = await settings();
  if (!alive()) return;
  const choice = entries.find((entry) => entry.spec.key === FILES_STARTUP)?.value;
  const note = startupNote(choice, entries.find((entry) => entry.spec.key === FILES_STARTUP_NOTE)?.value);
  if (note !== null) {
    // Si legge prima di aprire: una nota che non c'è più si dice, e non lascia
    // una scheda vuota sopra la sessione.
    try {
      await api.readDocument(note);
      if (!alive()) return;
      await openDocument(note, { unlessOpenedSince: decided });
    } catch (error) {
      if (alive()) notify(t("app.startup_note_failed", { path: note, reason: errorText(error) }), "guasto");
    }
    return;
  }
  const id = startupCommand(choice);
  const entry = id === null ? undefined : allCommands().find((candidate) => candidate.id === id);
  if (entry) startCommand(entry, paletteHost);
}

/// I gesti sul vault intero che il menu File e il chip del vault offrono:
/// snapshot completo e ripristino, cioè i comandi dell'host con il loro modulo
/// (che ora sceglie le cartelle col dialogo di sistema). Senza vault aperto, o
/// senza il comando nel registro, la voce non c'è.
const VAULT_GESTURES = [
  { command: "import.prepare", label: "menu.file.import_notes" },
  { command: "vault.export", label: "menu.file.export_vault" },
  { command: "vault.snapshot.create", label: "menu.file.snapshot_create" },
  { command: "vault.snapshot.apply", label: "menu.file.snapshot_apply" },
] as const;

export function vaultGestures(): { label: string; run(): void }[] {
  if (!state.vaultRoot) return [];
  return VAULT_GESTURES.flatMap(({ command, label }) => {
    const entry = allCommands().find((candidate) => candidate.id === command);
    return entry ? [{ label: t(label), run: () => startCommand(entry, paletteHost) }] : [];
  });
}

/// Come si esce dalla concentrazione lo si dice una volta per finestra: chi
/// l'ha letto lo sa, e ripeterlo a ogni ingresso riempirebbe le notifiche della
/// stessa istruzione.
let focusHinted = false;

/// La scrittura senza cornice: cassetti, ispettore, linguette e barra di
/// formato escono di scena, il binario e la barra del titolo si attenuano e
/// tornano al passaggio (un pannello chiesto dal binario fa uscire dalla
/// concentrazione); lo stesso comando, Esc o «Esci dalla concentrazione» nella banda
/// li rimettono. Lo stato lo legge anche chi sta sotto la shell
/// (`state/concentration.ts`); la pelle legge `data-focus-mode`.
function toggleFocusMode(force?: boolean): void {
  const app = document.getElementById("app");
  if (!app) return;
  const on = force ?? !app.hasAttribute("data-focus-mode");
  app.toggleAttribute("data-focus-mode", on);
  setConcentrating(on);
  const exit = document.getElementById(FOCUS_EXIT_ID);
  if (exit) {
    // Il bottone che sparisce non si porta via il fuoco: torna al testo.
    if (!on && exit === document.activeElement) focusEditor();
    exit.hidden = !on;
  }
  if (on && !focusHinted) {
    focusHinted = true;
    notify(t("shell.focus_on"), "info");
  }
}

const FOCUS_EXIT_ID = "status-focus-exit";

/// «Esci dalla concentrazione», in testa alla parte destra della banda, e Esc.
/// Esc esce soltanto se nessuno l'ha già preso: un menu, un dialogo, la
/// sbirciata, un completamento o il «/» lo chiudono in cattura o nell'editor
/// con `preventDefault`, e la concentrazione aspetta il prossimo. Con Vim
/// acceso Esc resta di Vim, che lo prende sempre. Il tasto Esc dei Blocchi
/// in concentrazione non seleziona il blocco (`blocks/selection.ts`).
function mountConcentration(lifetime: Lifetime): void {
  const end = document.getElementById("status-end");
  if (end) {
    const exit = document.createElement("button");
    exit.type = "button";
    exit.id = FOCUS_EXIT_ID;
    exit.className = "status-item status-item--button status-focus-exit";
    exit.hidden = !document.getElementById("app")?.hasAttribute("data-focus-mode");
    const label = (): void => {
      exit.textContent = t("shell.focus_exit");
    };
    label();
    lifetime.add(onLanguage(label));
    lifetime.listen(exit, "click", () => toggleFocusMode(false));
    end.prepend(exit);
    lifetime.add(() => exit.remove());
  }
  lifetime.listen(document, "keydown", (event: KeyboardEvent) => {
    if (!escapeLeavesConcentration(event)) return;
    event.preventDefault();
    toggleFocusMode(false);
  });
  lifetime.add(() => setConcentrating(false));
}

async function pickVault(): Promise<void> {
  if (pageWindowLifetime.closed) return;
  const dir = await pickVaultLocation();
  if (dir && !pageWindowLifetime.closed) await openVaultPath(dir);
}

/// Apre un vault con la procedura intera della shell: ciò che resta del vault
/// precedente scritto prima, poi stato di vista, segnale `vault` e view. È la
/// porta di una shell che sceglie i vault a modo suo (il pannello dello spazio
/// su mobile): li sceglie lei, li apre questa.
export function openVault(dir: string): Promise<void> {
  return openVaultPath(dir);
}

/// La sequenza vive in `state/vault-session.ts`; qui stanno le porte di resa
/// di questa shell: il nome nella barra del titolo, la barra laterale, le view
/// dichiarate, la rail e gli avvisi.
const vaultSession = createVaultSession({
  alive: () => !pageWindowLifetime.closed,
  notify,
  setWatcherOff,
  showVaultName,
  enterSidebar: enterVaultPanel,
  mountDeclaredViews: () => mountDeclaredViews(pageWindowLifetime),
  syncRail,
});
const openVaultPath = vaultSession.open;

// Un avvio che fallisce non deve morire in silenzio: senza questo, un errore
// dell'IPC lascia la finestra a metà (lista file sì, vault no) e l'unico posto
// dove si vedeva era la console della webview, che in un'app impacchettata non
// si apre. Questo era l'unico fallimento della shell che arrivasse all'utente, e
// ci arrivava perché la barra del vault è il posto più visibile che c'era; col
// §20.4 la superficie vera c'è, e questo punto smette di essere l'eccezione per
// diventare la regola. **La barra resta**, e non è un doppione: l'avviso dice
// cosa è successo mentre succede, la barra dice perché quella finestra è a metà
// anche a chi la guarda un minuto dopo — che è la stessa coppia «una volta /
// finché non è riparato» dello stato di salvataggio.
//
// **L'avvio si esporta** (§17.2): non perché qualcuno lo attenda in produzione
// — in produzione questo è l'ultimo file che viene eseguito, e non c'è nessuno
// dopo — ma perché senza questa riga l'avvio non è *osservabile*. Un E2E che
// non può aspettare la fine del montaggio deve dormire un tempo a caso e
// sperare, cioè diventa un presidio che ogni tanto passa; e questa è l'unica
// promessa che la shell fa sul proprio boot. Chi la esporta la dichiara.
export function mountDesktopShell(): Promise<Teardown> {
  if (mounted && !pageWindowLifetime.closed) return mounted;
  if (pageWindowLifetime.closed) pageWindowLifetime = openLifetime();
  const lifetime = pageWindowLifetime;
  mounted = init().catch((e) => {
    const reason = errorText(e);
    const alreadyClosed = lifetime.closed;
    if (!alreadyClosed) {
      pageEpoch++;
      lifetime.close();
      // Sotto lo strato d'avvio un avviso non si vedrebbe: il guasto lo dice
      // lo strato, con Riprova. Senza strato resta l'avviso.
      if (!fallito(reason)) notify(t("app.start_failed", { reason }), "guasto");
      vaultPathEl.textContent = t("app.start_failed", { reason });
    }
    return () => lifetime.close();
  });
  return mounted;
}

export const startup: Promise<Teardown> = mountDesktopShell();
