// Le preferenze della cornice della finestra: pillole dei file aperti
// (`chrome.tabs`), riga degli aiuti dei tasti (`chrome.keys`), numero massimo
// di riquadri affiancati (`chrome.panes.max`) e visibilità dello stato del
// documento (`chrome.status.visible`).
//
// L'autorità resta il file delle impostazioni della macchina; qui restano gli
// ultimi valori validi applicati alla pagina e letti dal layout, così ogni
// parte della cornice parte con i valori di serie finché l'host non risponde e
// riceve un solo evento (`fub:chrome-prefs`) quando una preferenza cambia.
import type { SettingEntry } from "../host/contract";

export const CHROME_TABS_KEY = "chrome.tabs";
export const CHROME_KEYS_KEY = "chrome.keys";
export const CHROME_PANES_MAX_KEY = "chrome.panes.max";
export const CHROME_PREFS_EVENT = "fub:chrome-prefs";

export type ChromeTabs = "head" | "tabs";
export type ChromeKeys = "min" | "show";

export const DEFAULT_CHROME_TABS: ChromeTabs = "head";
export const DEFAULT_CHROME_KEYS: ChromeKeys = "min";
export const DEFAULT_PANE_MAX = 4;
export const PANE_MAX_MIN = 2;
export const PANE_MAX_MAX = 8;

let currentTabs: ChromeTabs = DEFAULT_CHROME_TABS;
let currentKeys: ChromeKeys = DEFAULT_CHROME_KEYS;
let currentPaneMax = DEFAULT_PANE_MAX;

function parseTabs(value: unknown): ChromeTabs {
  return value === "tabs" || value === "head" ? value : DEFAULT_CHROME_TABS;
}

function parseKeys(value: unknown): ChromeKeys {
  return value === "show" || value === "min" ? value : DEFAULT_CHROME_KEYS;
}

function parsePaneMax(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= PANE_MAX_MIN && value <= PANE_MAX_MAX
    ? value
    : DEFAULT_PANE_MAX;
}

/// Numero massimo di riquadri affiancati nella finestra: dà il valore di serie
/// (4) finché le impostazioni non sono arrivate, o quando il valore letto è
/// sconosciuto, non intero o fuori intervallo.
export function paneMax(): number {
  return currentPaneMax;
}

/// Applica le preferenze della cornice lette dall'host: mette `data-tabs` e
/// `data-keys` sulla radice del documento, aggiorna `data-status-off` su `#app`
/// e manda `fub:chrome-prefs` quando almeno uno dei tre valori cambia.
export function applyChromePrefs(entries: readonly SettingEntry[]): void {
  const values = new Map(entries.map((entry) => [entry.spec.key, entry.value]));
  const nextTabs = parseTabs(values.get(CHROME_TABS_KEY));
  const nextKeys = parseKeys(values.get(CHROME_KEYS_KEY));
  const nextPaneMax = parsePaneMax(values.get(CHROME_PANES_MAX_KEY));
  const changed = nextTabs !== currentTabs || nextKeys !== currentKeys || nextPaneMax !== currentPaneMax;
  currentTabs = nextTabs;
  currentKeys = nextKeys;
  currentPaneMax = nextPaneMax;

  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.dataset.tabs = nextTabs;
    root.dataset.keys = nextKeys;
    const valid = values.get("chrome.schema") === 1;
    // Non c'è più una barra in fondo: l'impostazione accende e spegne lo stato
    // del documento nella barra del riquadro (`#pane-status`).
    document.getElementById("app")?.toggleAttribute("data-status-off", valid && values.get("chrome.status.visible") === false);
  }

  if (changed && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CHROME_PREFS_EVENT));
  }
}
