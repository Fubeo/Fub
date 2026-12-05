import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../../../host/contract";
import {
  activateSetting,
  forgetSettings,
  searchSettings,
  settingCard,
  settingsForAll,
  settingValueText,
} from "./settings-mode";

const toggleEntry = (overrides: Partial<SettingEntry> = {}): SettingEntry => ({
  spec: {
    key: "editor.spellcheck",
    label: "Controllo ortografico",
    description: "Segna le parole sconosciute mentre scrivi.",
    group: "Editor",
    scope: "machine",
    kind: { kind: "toggle", default: false },
    program_writable: true,
  },
  value: false,
  source: "default",
  ...overrides,
});

const choiceEntry = (): SettingEntry => ({
  spec: {
    key: "chrome.keys",
    label: "Suggerimenti di tasti",
    description: "Mostra la riga dei tasti nel lanciatore.",
    group: "Finestra e pannelli",
    scope: "machine",
    kind: {
      kind: "choice",
      default: "min",
      options: [
        { value: "min", label: "Solo il minimo" },
        { value: "show", label: "Mostra i tasti" },
      ],
    },
    program_writable: true,
  },
  value: "min",
  source: "default",
});

describe("settings-mode", () => {
  beforeEach(() => {
    forgetSettings();
  });

  it("cerca per etichetta, descrizione, gruppo e opzioni ignorando i diacritici", () => {
    const entries = [toggleEntry(), choiceEntry()];
    expect(searchSettings(entries, "ortografico").map((e) => e.spec.key)).toEqual(["editor.spellcheck"]);
    expect(searchSettings(entries, "mostra tasti").map((e) => e.spec.key)).toEqual(["chrome.keys"]);
    expect(searchSettings(entries, "inesistente")).toEqual([]);
  });

  it("in Tutto restituisce le impostazioni solo da due caratteri in su", async () => {
    const load = vi.fn(async () => [toggleEntry(), choiceEntry()]);
    expect(await settingsForAll("a", load)).toEqual([]);
    const rows = await settingsForAll("tasti", load);
    expect(rows.map((r) => r.entry.spec.key)).toEqual(["chrome.keys"]);
  });

  it("Invio apre la pagina delle impostazioni sulla voce", async () => {
    const open = vi.fn();
    const write = vi.fn();
    const outcome = await activateSetting(toggleEntry(), "here", { open, write });
    expect(outcome).toEqual({ kind: "opened" });
    expect(open).toHaveBeenCalledWith("editor.spellcheck");
    expect(write).not.toHaveBeenCalled();
  });

  it("Ctrl+Invio su un interruttore lo accende e lo spegne sul posto senza aprire niente", async () => {
    const open = vi.fn();
    const write = vi.fn(async () => {});
    const on = await activateSetting(toggleEntry({ value: false }), "split", { open, write });
    expect(open).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledWith("editor.spellcheck", true);
    expect(on.kind).toBe("toggled");
    if (on.kind === "toggled") {
      expect(on.entry.value).toBe(true);
      expect(on.label).toBe("Acceso");
      const off = await activateSetting(on.entry, "split", { open, write });
      expect(write).toHaveBeenCalledWith("editor.spellcheck", false);
      expect(off.kind).toBe("toggled");
      if (off.kind === "toggled") {
        expect(off.entry.value).toBe(false);
        expect(off.label).toBe("Spento");
      }
    }
  });

  it("Ctrl+Invio su una scelta si comporta come Invio e apre le Impostazioni", async () => {
    const open = vi.fn();
    const write = vi.fn();
    const outcome = await activateSetting(choiceEntry(), "split", { open, write });
    expect(outcome).toEqual({ kind: "opened" });
    expect(open).toHaveBeenCalledWith("chrome.keys");
    expect(write).not.toHaveBeenCalled();
  });

  it("Ctrl+Invio su un interruttore bloccato da un criterio non scrive e dice il motivo", async () => {
    const write = vi.fn();
    const outcome = await activateSetting(toggleEntry(), "split", {
      write,
      lockReason: () => "Impostata dall'organizzazione",
    });
    expect(outcome).toEqual({ kind: "blocked", reason: "Impostata dall'organizzazione" });
    expect(write).not.toHaveBeenCalled();
  });

  it("Ctrl+Invio con scrittura fallita non cambia il valore e restituisce l'errore", async () => {
    const entry = toggleEntry({ value: false });
    const write = vi.fn(async () => {
      throw new Error("Disco pieno");
    });
    const outcome = await activateSetting(entry, "split", { write });
    expect(outcome).toEqual({ kind: "failed", reason: "Disco pieno" });
    expect(entry.value).toBe(false);
  });

  it("costruisce il testo del valore e il quadro dell'anteprima", () => {
    expect(settingValueText(toggleEntry({ value: true }))).toBe("Acceso");
    expect(settingValueText(choiceEntry())).toBe("Solo il minimo");
    const card = settingCard(toggleEntry());
    expect(card.title).toBe("Controllo ortografico");
    expect(card.facts.length).toBeGreaterThanOrEqual(2);
  });
});
