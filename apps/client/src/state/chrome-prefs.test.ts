// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry, SettingValue } from "../host/contract";
import {
  applyChromePrefs,
  CHROME_KEYS_KEY,
  CHROME_PANES_MAX_KEY,
  CHROME_PREFS_EVENT,
  CHROME_TABS_KEY,
  DEFAULT_CHROME_KEYS,
  DEFAULT_CHROME_TABS,
  DEFAULT_PANE_MAX,
  paneMax,
} from "./chrome-prefs";

function entry(key: string, value: SettingValue): SettingEntry {
  return {
    spec: {
      key,
      label: key,
      description: "",
      group: "Interfaccia",
      scope: "machine",
      kind: { kind: "text", default: "" },
      program_writable: false,
    },
    value,
    source: "machine",
  };
}

function rawEntry(key: string, value: unknown): SettingEntry {
  return entry(key, value as SettingValue);
}

afterEach(() => {
  applyChromePrefs([]);
  document.body.replaceChildren();
  delete document.documentElement.dataset.tabs;
  delete document.documentElement.dataset.keys;
});

describe("le preferenze della cornice (chrome-prefs)", () => {
  it("prima che arrivino le impostazioni paneMax dà il valore di serie", async () => {
    // Un import pulito del modulo prova lo stato prima di qualunque lettura.
    vi.resetModules();
    const fresh = await import("./chrome-prefs");
    expect(fresh.paneMax()).toBe(DEFAULT_PANE_MAX);
  });

  it("applica data-tabs e data-keys su :root con i valori di serie se le chiavi mancano", () => {
    const fired = vi.fn();
    window.addEventListener(CHROME_PREFS_EVENT, fired);
    try {
      applyChromePrefs([]);
      expect(document.documentElement.dataset.tabs).toBe(DEFAULT_CHROME_TABS);
      expect(document.documentElement.dataset.keys).toBe(DEFAULT_CHROME_KEYS);
      expect(paneMax()).toBe(DEFAULT_PANE_MAX);
      expect(fired).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(CHROME_PREFS_EVENT, fired);
    }
  });

  it("emette fub:chrome-prefs solo quando un valore cambia davvero", () => {
    const fired = vi.fn();
    window.addEventListener(CHROME_PREFS_EVENT, fired);
    try {
      applyChromePrefs([entry(CHROME_TABS_KEY, "tabs"), entry(CHROME_KEYS_KEY, "show"), entry(CHROME_PANES_MAX_KEY, 6)]);
      expect(document.documentElement.dataset.tabs).toBe("tabs");
      expect(document.documentElement.dataset.keys).toBe("show");
      expect(paneMax()).toBe(6);
      expect(fired).toHaveBeenCalledTimes(1);

      // Rilettura identica: nessun evento superfluo.
      applyChromePrefs([entry(CHROME_TABS_KEY, "tabs"), entry(CHROME_KEYS_KEY, "show"), entry(CHROME_PANES_MAX_KEY, 6)]);
      expect(fired).toHaveBeenCalledTimes(1);

      // Cambia soltanto il numero massimo di riquadri: emette un altro evento.
      applyChromePrefs([entry(CHROME_TABS_KEY, "tabs"), entry(CHROME_KEYS_KEY, "show"), entry(CHROME_PANES_MAX_KEY, 2)]);
      expect(paneMax()).toBe(2);
      expect(fired).toHaveBeenCalledTimes(2);

      // Estremo alto dell'intervallo.
      applyChromePrefs([entry(CHROME_TABS_KEY, "tabs"), entry(CHROME_KEYS_KEY, "show"), entry(CHROME_PANES_MAX_KEY, 8)]);
      expect(paneMax()).toBe(8);
      expect(fired).toHaveBeenCalledTimes(3);
    } finally {
      window.removeEventListener(CHROME_PREFS_EVENT, fired);
    }
  });

  it("un valore sconosciuto, non intero o fuori intervallo vale quello di serie", () => {
    // Si parte da valori non di serie per verificare anche la notifica al rientro.
    applyChromePrefs([entry(CHROME_TABS_KEY, "tabs"), entry(CHROME_KEYS_KEY, "show"), entry(CHROME_PANES_MAX_KEY, 7)]);
    expect(paneMax()).toBe(7);

    const fired = vi.fn();
    window.addEventListener(CHROME_PREFS_EVENT, fired);
    try {
      applyChromePrefs([rawEntry(CHROME_TABS_KEY, "pillole"), rawEntry(CHROME_KEYS_KEY, "sempre"), rawEntry(CHROME_PANES_MAX_KEY, 9)]);
      expect(document.documentElement.dataset.tabs).toBe("head");
      expect(document.documentElement.dataset.keys).toBe("min");
      expect(paneMax()).toBe(4);
      expect(fired).toHaveBeenCalledTimes(1);

      for (const bad of [1, 0, -3, 9, 3.5, Number.NaN, Number.POSITIVE_INFINITY, "6", true, null]) {
        applyChromePrefs([rawEntry(CHROME_PANES_MAX_KEY, bad)]);
        expect(paneMax(), String(bad)).toBe(4);
      }
      for (const bad of ["", "auto", 1, true, null]) {
        applyChromePrefs([rawEntry(CHROME_TABS_KEY, bad), rawEntry(CHROME_KEYS_KEY, bad)]);
        expect(document.documentElement.dataset.tabs, String(bad)).toBe("head");
        expect(document.documentElement.dataset.keys, String(bad)).toBe("min");
      }
      // Tutti ricadono sul valore di serie già attivo: nessun altro evento.
      expect(fired).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(CHROME_PREFS_EVENT, fired);
    }
  });

  it("aggiorna data-status-off su #app solo con chrome.schema === 1", () => {
    const app = document.createElement("div");
    app.id = "app";
    document.body.append(app);

    const fired = vi.fn();
    window.addEventListener(CHROME_PREFS_EVENT, fired);
    try {
      applyChromePrefs([entry("chrome.schema", 1), entry("chrome.status.visible", false)]);
      expect(app.hasAttribute("data-status-off")).toBe(true);
      expect(fired).not.toHaveBeenCalled();

      applyChromePrefs([entry("chrome.schema", 1), entry("chrome.status.visible", true)]);
      expect(app.hasAttribute("data-status-off")).toBe(false);

      // Senza schema valido non spegne lo stato.
      applyChromePrefs([entry("chrome.status.visible", false)]);
      expect(app.hasAttribute("data-status-off")).toBe(false);
    } finally {
      window.removeEventListener(CHROME_PREFS_EVENT, fired);
    }
  });
});
