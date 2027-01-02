// @vitest-environment happy-dom
// Ciò che lo Scrittoio aggiunge alle preferenze, provato sopra la vista vera
// (`panels/settings.ts`): è lei che riscrive il corpo, scrive i valori e
// rimette il fuoco, ed è con lei che questi pezzi devono reggere.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../../../host/contract";

const fake = vi.hoisted(() => {
  const box = {
    entries: [] as SettingEntry[],
    setSetting: vi.fn(),
    resetSetting: vi.fn(),
    // Come il kernel vero: più ascoltatori per lo stesso evento (il pannello e
    // la sua pagina «Componenti» ascoltano entrambi `setting_changed`).
    listeners: new Map<string, Set<(event: { key?: string }) => void>>(),
  };
  return box;
});

vi.mock("../../../host/ipc", () => ({
  api: {
    setSetting: fake.setSetting,
    resetSetting: fake.resetSetting,
    settingsProfiles: async () => ({ active: "default", names: ["default"] }),
    knownVaults: async () => [],
    frameCapabilities: async () => ({ system: true, custom: true }),
    settingRequiresReopen: async () => false,
  },
}));
vi.mock("../../../host/dialog", () => ({ confirm: vi.fn(async () => true), pickFile: vi.fn(), pickFolder: vi.fn() }));
vi.mock("../../../platform/confirm", () => ({ confirm: vi.fn(async () => true) }));
vi.mock("../../../host/query", () => ({ settings: async () => fake.entries }));
vi.mock("../../../state/kernel", () => ({
  onEvent: (type: string, listener: (event: { key?: string }) => void) => {
    const set = fake.listeners.get(type) ?? new Set();
    set.add(listener);
    fake.listeners.set(type, set);
    return () => {
      set.delete(listener);
    };
  },
}));
vi.mock("../../../ui/commands", () => ({ allCommands: () => [], shortcutCommands: () => [], commandOfKeybindingKey: () => null, keybindingKey: (id: string) => id, registerComponentRow: () => () => {}, registerSettingRow: () => () => {} }));
vi.mock("../../../ui/permissions", () => ({ TRUST_LABELS: {}, isPermissionKey: () => false, rows: () => [] }));
vi.mock("../../../ui/a11y", () => ({ trapFocus: () => () => {} }));
vi.mock("../../../ui/motion", () => ({
  enterSurface: () => {},
  exitSurface: (_el: HTMLElement, done: () => void) => done(),
}));
vi.mock("../../../ui/tooltip", () => ({
  setTooltip: (el: HTMLElement, text: string) => {
    el.dataset.tip = text;
  },
}));
vi.mock("../../../ui/notify", () => ({ notify: vi.fn() }));

import { mountSettings } from "../../../panels/settings";
import { pageIdForEntry } from "../../../panels/settings-nav";
import { SCRITTOIO_SERIES } from "../../../theme/scrittoio/series";
import { declareThemeSeries } from "../../../theme/theme";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { mountPreferences } from "./index";

const SPACE = "chrome.compactness";
const ACCENT = "appearance.accent";

function entry(
  key: string,
  kind: SettingEntry["spec"]["kind"],
  value: SettingEntry["value"],
  source: SettingEntry["source"] = "default",
): SettingEntry {
  return {
    spec: { key, label: `etichetta ${key}`, description: `prosa ${key}`, group: "Aspetto", scope: "machine", kind, program_writable: false },
    value,
    source,
  };
}

function entries(): SettingEntry[] {
  return [
    entry("appearance.theme", { kind: "choice", default: "", options: [{ value: "", label: "Sistema" }, { value: "light", label: "Chiaro" }] }, ""),
    entry(ACCENT, { kind: "number", default: 160, min: 0, max: 360 }, 160),
    entry(SPACE, { kind: "number", default: 0, min: 0, max: 4 }, 0),
    entry("appearance.body", { kind: "number", default: 16, min: 12, max: 28 }, 16),
  ];
}

// happy-dom tiene la callback di un MutationObserver soltanto con un `WeakRef`:
// alla prima raccolta l'osservatore tace, senza errori, e i pezzi smettono di
// seguire la vista a metà del file. Per questo file un riferimento debole è
// forte: l'osservatore vive finché lo si scollega, come in un browser.
const realWeakRef = globalThis.WeakRef;
beforeAll(() => {
  class Held<T extends object> {
    readonly #value: T;
    constructor(value: T) {
      this.#value = value;
    }
    deref(): T {
      return this.#value;
    }
  }
  (globalThis as { WeakRef: unknown }).WeakRef = Held;
});
afterAll(() => {
  globalThis.WeakRef = realWeakRef;
});

let lifetime: Lifetime;
let teardownView: () => void = () => {};
let restoreSeries: () => void = () => {};

async function settled(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function openPanel(list: SettingEntry[] = entries(), pageId?: string): Promise<void> {
  fake.entries = list;
  document.body.innerHTML = `
    <button id="open-settings"></button>
    <section id="settings-panel" class="settings-panel" hidden>
      <button id="settings-close"></button>
      <div id="settings-tabs"><button data-tab="settings"></button><button data-tab="vault"></button></div>
      <label class="settings-search"><span id="settings-search-icon"></span><input id="settings-search" type="search" /><button id="settings-search-clear" type="button" hidden></button></label>
      <button id="settings-modified" type="button" aria-pressed="false"><span id="settings-modified-icon"></span><span id="settings-modified-count" hidden></span></button>
      <span id="settings-count" role="status"></span>
      <div id="settings-scroll"><div id="settings-body"></div></div>
    </section>`;
  teardownView = mountSettings({ openVault: async () => "opened", reloadProvider: async () => {} }) ?? (() => {});
  lifetime = openLifetime();
  mountPreferences(lifetime);
  document.querySelector<HTMLButtonElement>("#open-settings")!.click();
  const targetPage = pageId ?? (list[0] ? pageIdForEntry(list[0]) : "colore");
  await vi.waitFor(() => expect(document.querySelector(`button[data-settings-page="${targetPage}"]`)).not.toBeNull());
  document.querySelector<HTMLButtonElement>(`button[data-settings-page="${targetPage}"]`)!.click();
  await vi.waitFor(() => {
    expect(document.querySelector("#settings-body .setting-row")).not.toBeNull();
  });
  await settled();
}

const row = (key: string): HTMLElement => document.querySelector<HTMLElement>(`.setting-row[data-setting-key="${key}"]`)!;
const native = (key: string): HTMLInputElement => document.getElementById(`setting-${key}`) as HTMLInputElement;
const swatch = (id: string): HTMLButtonElement => document.getElementById(`prefs-accent-${id}`) as HTMLButtonElement;
const checkedIn = (selector: string): string[] =>
  [...document.querySelectorAll(`${selector} [role="radio"][aria-checked="true"]`)].map((radio) => radio.id);

function press(target: HTMLElement, key: string): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/// Un valore cambiato da fuori (il menu Vista, il lanciatore, un'altra finestra).
async function changedOutside(key: string, value: SettingEntry["value"]): Promise<void> {
  const found = fake.entries.find((candidate) => candidate.spec.key === key)!;
  found.value = value;
  found.source = "machine";
  for (const listener of fake.listeners.get("setting_changed") ?? []) listener({ key });
  await settled();
}

beforeEach(() => {
  vi.clearAllMocks();
  restoreSeries = declareThemeSeries(SCRITTOIO_SERIES);
  document.documentElement.dataset.theme = "light";
  fake.setSetting.mockImplementation(async (key: string, value: unknown) => {
    const found = fake.entries.find((candidate) => candidate.spec.key === key)!;
    found.value = value as SettingEntry["value"];
    found.source = "machine";
  });
  fake.resetSetting.mockImplementation(async (key: string) => {
    const found = fake.entries.find((candidate) => candidate.spec.key === key)!;
    if (found.spec.kind.kind === "number") found.value = found.spec.kind.default;
    found.source = "default";
  });
});

afterEach(() => {
  document.querySelector<HTMLButtonElement>("#settings-close")?.click();
  lifetime.close();
  teardownView();
  restoreSeries();
});

describe("l'accento", () => {
  it("otto campioni e la tinta su misura, in un gruppo di scelta", async () => {
    await openPanel();
    const group = row(ACCENT).querySelector<HTMLElement>(".prefs-accent-swatches")!;
    expect(group.getAttribute("role")).toBe("radiogroup");
    expect([...group.querySelectorAll<HTMLElement>('[role="radio"]')].map((radio) => radio.dataset.accent)).toEqual([
      "smeraldo", "matita-blu", "viola", "prugna", "terracotta", "ocra", "salvia", "petrolio", "custom",
    ]);
    expect(swatch("ocra").getAttribute("aria-label")).toBe("Ocra");
    expect(swatch("custom").getAttribute("aria-label")).toBe("Su misura");
    // Ogni campione porta il colore che l'accento avrebbe, e un segno per la scelta.
    expect(swatch("ocra").style.getPropertyValue("--prefs-swatch")).toMatch(/^#[0-9a-f]{6}$/);
    expect(swatch("ocra").style.getPropertyValue("--prefs-swatch")).not.toBe(swatch("viola").style.getPropertyValue("--prefs-swatch"));
    expect(swatch("ocra").querySelector(".prefs-swatch-mark")).not.toBeNull();
    expect(native(ACCENT).closest<HTMLElement>(".setting-range")!.hidden).toBe(true);
  });

  it("mai scelto: vale il predefinito, che l'host e la serie dichiarano uguale", async () => {
    await openPanel();
    expect(native(ACCENT).value).toBe("160");
    expect(checkedIn(".prefs-accent")).toEqual(["prefs-accent-smeraldo"]);
  });

  it("scelto: il campione con quella tinta", async () => {
    const list = entries();
    list[1] = entry(ACCENT, { kind: "number", default: 160, min: 0, max: 360 }, 130, "machine");
    await openPanel(list);
    expect(checkedIn(".prefs-accent")).toEqual(["prefs-accent-salvia"]);
    expect(row(ACCENT).querySelector(".setting-default")?.textContent).toBe("Predefinito: Smeraldo");
  });

  it("chi aveva scelto la matita blu, la serie di prima, la ritrova scelta", async () => {
    const list = entries();
    list[1] = entry(ACCENT, { kind: "number", default: 160, min: 0, max: 360 }, 265, "machine");
    await openPanel(list);
    expect(native(ACCENT).value).toBe("265");
    expect(checkedIn(".prefs-accent")).toEqual(["prefs-accent-matita-blu"]);
  });

  it("un campione scrive la sua tinta nella stessa chiave, come numero", async () => {
    await openPanel();
    swatch("terracotta").click();
    await settled();
    expect(fake.setSetting).toHaveBeenCalledTimes(1);
    expect(fake.setSetting).toHaveBeenCalledWith(ACCENT, 55);
    expect(checkedIn(".prefs-accent")).toEqual(["prefs-accent-terracotta"]);
    expect(document.activeElement).toBe(swatch("terracotta"));
    expect(row(ACCENT).querySelector<HTMLElement>(".prefs-accent-custom")!.hidden).toBe(true);
  });

  it("le frecce passano da un campione all'altro", async () => {
    await openPanel();
    swatch("matita-blu").focus();
    press(swatch("matita-blu"), "ArrowRight");
    await settled();
    expect(fake.setSetting).toHaveBeenLastCalledWith(ACCENT, 300);
    expect(document.activeElement).toBe(swatch("viola"));
  });

  it("una tinta che non è di nessun campione è «su misura», col cursore sulla tinta", async () => {
    const list = entries();
    list[1] = entry(ACCENT, { kind: "number", default: 160, min: 0, max: 360 }, 172, "machine");
    await openPanel(list);
    expect(checkedIn(".prefs-accent")).toEqual(["prefs-accent-custom"]);
    const custom = row(ACCENT).querySelector<HTMLElement>(".prefs-accent-custom")!;
    expect(custom.hidden).toBe(false);
    const slider = document.getElementById("prefs-accent-hue") as HTMLInputElement;
    expect(slider.value).toBe("172");
    expect(custom.querySelector(".prefs-hue-value")?.textContent).toBe("172°");
    expect(document.querySelector<HTMLLabelElement>('label[for="prefs-accent-hue"]')?.textContent).toBe("Tinta su misura");
  });

  it("«su misura» apre il cursore senza scrivere; il cursore scrive al rilascio", async () => {
    await openPanel();
    swatch("custom").click();
    await settled();
    expect(fake.setSetting).not.toHaveBeenCalled();
    expect(checkedIn(".prefs-accent")).toEqual(["prefs-accent-custom"]);
    const slider = document.getElementById("prefs-accent-hue") as HTMLInputElement;
    expect(row(ACCENT).querySelector<HTMLElement>(".prefs-accent-custom")!.hidden).toBe(false);
    expect(slider.value).toBe("160");

    // Trascinare non è scrivere, e il cursore resta dove lo porta la mano.
    slider.focus();
    slider.value = "200";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    await settled();
    expect(fake.setSetting).not.toHaveBeenCalled();
    expect(slider.value).toBe("200");
    expect(row(ACCENT).querySelector(".prefs-hue-value")?.textContent).toBe("200°");

    slider.dispatchEvent(new Event("change", { bubbles: true }));
    await settled();
    expect(fake.setSetting).toHaveBeenCalledWith(ACCENT, 200);
    expect(checkedIn(".prefs-accent")).toEqual(["prefs-accent-custom"]);
    expect(document.activeElement).toBe(slider);
  });

  it("il cursore non perde mai il fuoco: né mentre scrive, né quando la riga si aggiorna", async () => {
    await openPanel();
    let release: () => void = () => {};
    fake.setSetting.mockImplementationOnce((key: string, value: unknown) => new Promise<void>((resolve) => {
      release = () => {
        const found = fake.entries.find((candidate) => candidate.spec.key === key)!;
        found.value = value as SettingEntry["value"];
        found.source = "machine";
        resolve();
      };
    }));
    swatch("custom").click();
    await settled();
    const slider = document.getElementById("prefs-accent-hue") as HTMLInputElement;
    const rowBefore = row(ACCENT);
    slider.focus();
    let blurs = 0;
    slider.addEventListener("blur", () => blurs++);
    slider.value = "200";
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    await settled();
    expect(row(ACCENT).getAttribute("aria-busy")).toBe("true");
    expect(slider.disabled).toBe(false);
    expect(document.activeElement).toBe(slider);
    release();
    await settled();
    // La riga aggiornata sul posto: lo stesso nodo, la veste mai staccata.
    expect(row(ACCENT)).toBe(rowBefore);
    expect(row(ACCENT).getAttribute("aria-busy")).toBeNull();
    expect(native(ACCENT).value).toBe("200");
    expect(slider.value).toBe("200");
    expect(document.activeElement).toBe(slider);
    expect(blurs).toBe(0);
  });

  it("su misura resta tale anche sulla tinta di un campione, finché le preferenze restano aperte", async () => {
    await openPanel();
    swatch("custom").click();
    const slider = document.getElementById("prefs-accent-hue") as HTMLInputElement;
    slider.value = "300";
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    await settled();
    expect(checkedIn(".prefs-accent")).toEqual(["prefs-accent-custom"]);

    document.querySelector<HTMLButtonElement>("#settings-close")!.click();
    await settled();
    document.querySelector<HTMLButtonElement>("#open-settings")!.click();
    await settled();
    expect(checkedIn(".prefs-accent")).toEqual(["prefs-accent-viola"]);
  });

  it("segue la luce: i campioni si ricolorano", async () => {
    await openPanel();
    const day = swatch("ocra").style.getPropertyValue("--prefs-swatch");
    document.documentElement.dataset.theme = "dark";
    await settled();
    expect(swatch("ocra").style.getPropertyValue("--prefs-swatch")).not.toBe(day);
  });

  it("una scrittura rifiutata riporta il cursore sulla tinta vera", async () => {
    const list = entries();
    list[1] = entry(ACCENT, { kind: "number", default: 160, min: 0, max: 360 }, 172, "machine");
    await openPanel(list);
    fake.setSetting.mockRejectedValueOnce(new Error("no"));
    const slider = document.getElementById("prefs-accent-hue") as HTMLInputElement;
    slider.value = "10";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    await settled();
    expect(slider.value).toBe("172");
    expect(row(ACCENT).querySelector(".setting-control > .setting-error")).not.toBeNull();
  });
});

describe("la finestra delle preferenze", () => {
  it("ha un velo che c'è quando c'è lei", async () => {
    await openPanel();
    const scrim = document.querySelector<HTMLElement>(".settings-scrim")!;
    expect(scrim.nextElementSibling?.id).toBe("settings-panel");
    expect(scrim.hidden).toBe(false);
    document.querySelector<HTMLButtonElement>("#settings-close")!.click();
    await settled();
    expect(scrim.hidden).toBe(true);
  });

  it("un gesto cominciato e finito sul velo chiude; uno cominciato nella finestra no", async () => {
    await openPanel();
    const scrim = document.querySelector<HTMLElement>(".settings-scrim")!;
    const panel = document.getElementById("settings-panel")!;
    scrim.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settled();
    expect(panel.hidden).toBe(false);

    scrim.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    scrim.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settled();
    expect(panel.hidden).toBe(true);
  });

  it("l'anteprima sta in testa alla sezione dell'aspetto, ed è un'immagine con un nome", async () => {
    await openPanel();
    const preview = document.querySelector<HTMLElement>(".prefs-preview")!;
    expect(preview.parentElement).toBe(row("appearance.theme").closest(".settings-card"));
    expect(preview.parentElement!.firstElementChild).toBe(preview);
    expect(preview.getAttribute("role")).toBe("img");
    expect(preview.getAttribute("aria-label")).toBe("Anteprima dell'aspetto");
    // Sopravvive a una riscrittura: stesso nodo.
    await changedOutside("appearance.body", 18);
    expect(document.querySelector(".prefs-preview")).toBe(preview);
  });

  it("sotto un filtro l'anteprima si toglie, e le righe vestite si trovano ancora", async () => {
    await openPanel(entries(), "colore");
    const search = document.getElementById("settings-search") as HTMLInputElement;
    search.value = SPACE;
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await settled();
    const preview = document.querySelector<HTMLElement>(".prefs-preview");
    expect(preview === null || preview.hidden).toBe(true);
    expect(row(SPACE).hidden).toBe(false);
    expect(row(ACCENT)).toBeNull();
    expect(row(SPACE).querySelector(".setting-step")).not.toBeNull();
    search.value = "";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await settled();
    expect(document.querySelector<HTMLElement>(".prefs-preview")!.hidden).toBe(false);
  });

  it("in un'altra scheda i pezzi si tolgono, e tornano con la configurazione", async () => {
    await openPanel(entries(), "colore");
    document.querySelector<HTMLButtonElement>('#settings-tabs [data-settings-page="vault"]')!.click();
    await settled();
    expect(document.querySelector("#settings-body .prefs-accent")).toBeNull();
    expect(document.querySelector("#settings-body .prefs-preview")).toBeNull();
    document.querySelector<HTMLButtonElement>('#settings-tabs [data-settings-page="colore"]')!.click();
    await settled();
    expect(row(ACCENT).querySelector(".prefs-accent")).not.toBeNull();
    expect(document.querySelector("#settings-body .prefs-preview")).not.toBeNull();
  });

  it("chiusa la vita non resta niente di suo, e la riga torna quella della vista", async () => {
    await openPanel(entries(), "colore");
    lifetime.close();
    expect(document.querySelector(".prefs-accent, .prefs-preview, .settings-scrim")).toBeNull();
    await changedOutside(ACCENT, 120);
    expect(native(ACCENT).closest<HTMLElement>(".setting-range")!.hidden).toBe(false);
    expect(document.querySelector(".prefs-accent")).toBeNull();
  });
});

