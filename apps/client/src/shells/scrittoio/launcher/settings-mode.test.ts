import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../../../host/contract";
import { t } from "../../../i18n/strings";
import { enterVaultVisit, leaveVaultVisit } from "../../../state/store";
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

const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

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

  it("due Ctrl+Invio ravvicinati sulla stessa riga si accodano e scrivono acceso poi spento", async () => {
    const firstStarted = deferred();
    const first = deferred();
    const secondStarted = deferred();
    const second = deferred();
    const calls: boolean[] = [];
    let firstDone = false;
    let secondStartedAfterFirst = false;
    const write = vi.fn(async (_key: string, value: boolean) => {
      calls.push(value);
      if (calls.length === 1) {
        firstStarted.resolve();
        await first.promise;
        firstDone = true;
      } else {
        secondStartedAfterFirst = firstDone;
        secondStarted.resolve();
        await second.promise;
      }
    });
    const row = toggleEntry({ value: false });
    const p1 = activateSetting(row, "split", { write });
    const p2 = activateSetting(row, "split", { write });

    await firstStarted.promise;
    expect(calls).toEqual([true]);

    first.resolve();
    const outcome1 = await p1;
    await secondStarted.promise;
    expect(secondStartedAfterFirst).toBe(true);
    expect(calls).toEqual([true, false]);

    second.resolve();
    const outcome2 = await p2;

    expect(write).toHaveBeenNthCalledWith(1, "editor.spellcheck", true);
    expect(write).toHaveBeenNthCalledWith(2, "editor.spellcheck", false);
    expect(outcome1.kind).toBe("toggled");
    if (outcome1.kind === "toggled") {
      expect(outcome1.entry.value).toBe(true);
      expect(outcome1.label).toBe("Acceso");
    }
    expect(outcome2.kind).toBe("toggled");
    if (outcome2.kind === "toggled") {
      expect(outcome2.entry.value).toBe(false);
      expect(outcome2.label).toBe("Spento");
    }
  });

  it("un secondo Ctrl+Invio su una voce del vault non si scrive nel vault aperto intanto", async () => {
    enterVaultVisit("/uno");
    const first = deferred();
    const write = vi.fn(() => first.promise);
    const base = toggleEntry();
    const row = toggleEntry({ spec: { ...base.spec, key: "versioning.enabled", scope: "vault" } });
    const one = activateSetting(row, "split", { write });
    const two = activateSetting(row, "split", { write });
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    leaveVaultVisit();
    enterVaultVisit("/due");
    // Nel vault nuovo la stessa voce parte dal suo valore.
    const other = vi.fn(async () => {});
    const three = activateSetting({ ...row, value: true }, "split", { write: other });
    first.resolve();
    expect((await one).kind).toBe("toggled");
    expect(await two).toEqual({ kind: "failed", reason: t("settings.draft.vault_closed") });
    expect(write).toHaveBeenCalledTimes(1);
    expect((await three).kind).toBe("toggled");
    expect(other).toHaveBeenCalledWith("versioning.enabled", false);
  });

  it("se la prima di due scritture ravvicinate fallisce, la seconda scrive ancora acceso", async () => {
    const firstStarted = deferred();
    const first = deferred();
    let attempt = 0;
    const write = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) {
        firstStarted.resolve();
        await first.promise;
      }
    });
    const row = toggleEntry({ value: false });
    const p1 = activateSetting(row, "split", { write });
    const p2 = activateSetting(row, "split", { write });

    await firstStarted.promise;
    expect(write).toHaveBeenCalledTimes(1);

    first.reject(new Error("Disco pieno"));
    const [outcome1, outcome2] = await Promise.all([p1, p2]);

    expect(outcome1).toEqual({ kind: "failed", reason: "Disco pieno" });
    expect(write).toHaveBeenNthCalledWith(1, "editor.spellcheck", true);
    expect(write).toHaveBeenNthCalledWith(2, "editor.spellcheck", true);
    expect(outcome2.kind).toBe("toggled");
    if (outcome2.kind === "toggled") {
      expect(outcome2.entry.value).toBe(true);
      expect(outcome2.label).toBe("Acceso");
    }
  });

  it("due chiamate una dopo l'altra ripartono dal valore della riga se cambiato altrove", async () => {
    const write = vi.fn(async () => {});
    const first = await activateSetting(toggleEntry({ value: false }), "split", { write });
    expect(first.kind).toBe("toggled");
    expect(write).toHaveBeenNthCalledWith(1, "editor.spellcheck", true);

    // Dopo la fine della prima scrittura il valore è cambiato altrove: la riga
    // nuova porta `false` e la chiamata successiva riparte da lì.
    const second = await activateSetting(toggleEntry({ value: false }), "split", { write });
    expect(write).toHaveBeenNthCalledWith(2, "editor.spellcheck", true);
    expect(second.kind).toBe("toggled");
    if (second.kind === "toggled") {
      expect(second.entry.value).toBe(true);
      expect(second.label).toBe("Acceso");
    }
  });

  it("costruisce il testo del valore e il quadro dell'anteprima", () => {
    expect(settingValueText(toggleEntry({ value: true }))).toBe("Acceso");
    expect(settingValueText(choiceEntry())).toBe("Solo il minimo");
    const card = settingCard(toggleEntry());
    expect(card.title).toBe("Controllo ortografico");
    expect(card.facts.length).toBeGreaterThanOrEqual(2);
    // L'anteprima si ridisegna quando cambia la chiave: col valore, quindi.
    expect(settingCard(toggleEntry({ value: true })).key).not.toBe(settingCard(toggleEntry({ value: false })).key);
  });
});
