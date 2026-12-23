// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../host/contract";

const mocks = vi.hoisted(() => ({
  setSetting: vi.fn(async () => {}),
  writeRow: vi.fn((_key: string, _attempted: string | null, action: () => Promise<void>) => action()),
  refuseRow: vi.fn(),
  showContextMenu: vi.fn(),
  commands: [] as Array<{ id: string; title: string; run: (() => void) | null }>,
}));

vi.mock("../host/ipc", () => ({
  api: {
    setSetting: mocks.setSetting,
  },
}));

vi.mock("../ui/menu", () => ({
  showContextMenu: mocks.showContextMenu,
}));

vi.mock("../ui/commands", () => ({
  allCommands: () => mocks.commands,
}));

vi.mock("./settings", async () => {
  const radio = await import("./settings-radio");
  return {
    blockedRows: new Set<string>(),
    installRadioGroup: radio.installRadioGroup,
    refuseRow: mocks.refuseRow,
    writeRow: mocks.writeRow,
  };
});

import { applyDependency, renderMappedControl } from "./settings-controls";

function choiceEntry(key: string, value: string, options: Array<{ value: string; label: string }>): SettingEntry {
  return {
    spec: {
      key,
      label: `Etichetta ${key}`,
      description: "",
      group: "Aspetto",
      scope: "machine",
      kind: { kind: "choice", default: options[0]!.value, options },
      program_writable: false,
    },
    value,
    source: "default",
  };
}

function numberEntry(key: string, value: number, min: number | null, max: number | null): SettingEntry {
  return {
    spec: {
      key,
      label: `Etichetta ${key}`,
      description: "",
      group: "Aspetto",
      scope: "machine",
      kind: { kind: "number", default: value, min, max },
      program_writable: false,
    },
    value,
    source: "default",
  };
}

describe("settings-controls (T7)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.commands.length = 0;
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("cards: radiogroup con roving tabindex e frecce", () => {
    const entry = choiceEntry("appearance.theme", "light", [
      { value: "light", label: "Chiaro" },
      { value: "dark", label: "Scuro" },
    ]);
    const el = renderMappedControl(entry, { key: entry.spec.key, form: "cards", art: "theme" }, "setting-appearance.theme")!;
    document.body.append(el);
    expect(el.getAttribute("role")).toBe("radiogroup");
    const cards = [...el.querySelectorAll<HTMLButtonElement>(".setting-card")];
    expect(cards).toHaveLength(2);
    expect(cards.map((c) => c.tabIndex)).toEqual([0, -1]);
    cards[0]!.focus();
    cards[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(cards.map((c) => c.getAttribute("aria-checked"))).toEqual(["false", "true"]);
    expect(mocks.setSetting).toHaveBeenCalledWith("appearance.theme", "dark");
  });

  it("cards: una voce senza figura non porta un riquadro, e una nota sta sotto il nome", () => {
    const options = ["armonia", "aurora"].map((value) => ({ value, label: value }));
    const row = (key: string) => ({
      spec: { key, label: key, description: "", group: "", scope: "machine" as const, kind: { kind: "choice" as const, default: "armonia", options }, program_writable: false },
      value: "armonia",
      source: "default" as const,
    });
    const plain = renderMappedControl(row("x.y"), { key: "x.y", form: "cards" }, "setting-x.y")!;
    expect(plain.querySelectorAll(".setting-card")).toHaveLength(2);
    expect(plain.querySelector(".setting-card-art, .setting-card-note")).toBeNull();
    const key = "appearance.diagram-style";
    const named = row(key);
    named.spec.kind.options = [{ value: "armonia", label: "Armonia — segue il tema" }, { value: "aurora", label: "Aurora" }];
    const drawn = renderMappedControl(named, { key, form: "cards", art: "diagram", w: 118 }, `setting-${key}`)!;
    expect(drawn.dataset.n).toBe("2");
    expect(drawn.style.getPropertyValue("--card-w")).toBe("118px");
    expect(drawn.querySelectorAll(".setting-card-art")).toHaveLength(2);
    expect([...drawn.querySelectorAll(".setting-card-label")].map((name) => name.textContent)).toEqual(["Armonia", "Aurora"]);
    expect(drawn.querySelectorAll(".setting-card-note")).toHaveLength(2);
  });

  it("cards: la voce di un carattere mostra il suo campione", () => {
    const entry = choiceEntry("appearance.font", "newsreader", [
      { value: "newsreader", label: "Newsreader" },
      { value: "literata", label: "Literata" },
    ]);
    const el = renderMappedControl(entry, { key: entry.spec.key, form: "cards", art: "tx", face: "read" }, "setting-appearance.font")!;
    const arts = [...el.querySelectorAll<HTMLElement>(".setting-card-art")];
    expect(arts.map((art) => art.textContent)).toEqual(["AgLe luci arrivano", "AgLe luci arrivano"]);
    expect(arts.map((art) => /Newsreader|Literata/.exec(art.style.fontFamily)?.[0])).toEqual(["Newsreader", "Literata"]);
  });

  it("pick: apre il menu con voci menuitemradio e scrive la scelta", () => {
    const entry = choiceEntry("locale.language", "it", [
      { value: "it", label: "Italiano" },
      { value: "en", label: "English" },
    ]);
    const el = renderMappedControl(entry, { key: entry.spec.key, form: "pick" }, "setting-locale.language")!;
    document.body.append(el);
    expect(el.getAttribute("aria-haspopup")).toBe("menu");
    el.click();
    expect(mocks.showContextMenu).toHaveBeenCalledTimes(1);
    const [, items] = mocks.showContextMenu.mock.calls[0]!;
    expect(items).toHaveLength(2);
    items[1].action();
    expect(mocks.setSetting).toHaveBeenCalledWith("locale.language", "en");
  });

  it("step: pulsanti +/-, tastiera, scala/unità e rifiuto fuori limiti", () => {
    const entry = numberEntry("appearance.zoom", 1, 0.5, 2);
    const el = renderMappedControl(
      entry,
      { key: entry.spec.key, form: "step", scale: 100, step: 0.1, unit: "%" },
      "setting-appearance.zoom",
    )!;
    document.body.append(el);
    const input = el.querySelector<HTMLInputElement>(".setting-step-input")!;
    const plus = el.querySelector<HTMLButtonElement>('[data-step="plus"]')!;
    expect(input.value).toBe("100");
    expect(el.querySelector(".setting-step-unit")?.textContent).toBe("%");

    plus.click();
    expect(mocks.setSetting).toHaveBeenCalledWith("appearance.zoom", 1.1);

    input.value = "999";
    input.dispatchEvent(new Event("change"));
    expect(mocks.refuseRow).toHaveBeenCalledWith("appearance.zoom", expect.any(String), "999");

    input.value = "abc";
    input.dispatchEvent(new Event("change"));
    expect(mocks.refuseRow).toHaveBeenCalledWith("appearance.zoom", expect.any(String), "abc");
  });

  it("action: nasconde il bottone se il comando manca e lo invoca se presente", () => {
    const entry = numberEntry("~backup", 0, null, null);
    const hiddenBtn = renderMappedControl(entry, { key: "~backup", form: "action", command: "vault.backup" }, "setting-backup")!;
    expect(hiddenBtn.hidden).toBe(true);

    const run = vi.fn();
    mocks.commands.push({ id: "vault.backup", title: "Fai un backup", run });
    const btn = renderMappedControl(entry, { key: "~backup", form: "action", command: "vault.backup" }, "setting-backup")!;
    expect(btn.hidden).toBe(false);
    expect(btn.textContent).toBe("Fai un backup");
    btn.click();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("applyDependency: spegne la riga quando la dipendenza non è soddisfatta", () => {
    const rowEl = document.createElement("div");
    rowEl.innerHTML = '<div class="setting-text"></div><div class="setting-control"><input type="checkbox" /></div>';
    const dep: SettingEntry = {
      spec: {
        key: "sync.enabled",
        label: "Sincronizzazione",
        description: "",
        group: "Sync",
        scope: "vault",
        kind: { kind: "toggle", default: false },
        program_writable: false,
      },
      value: false,
      source: "default",
    };
    const byKey = new Map([[dep.spec.key, dep]]);
    applyDependency(rowEl, { key: "sync.auto", form: "switch", dep: ["sync.enabled", true] }, byKey);
    expect(rowEl.dataset.depOff).toBe("true");
    expect(rowEl.querySelector("input")!.disabled).toBe(true);
    expect(rowEl.querySelector(".setting-dep-note")?.textContent).toContain("Sincronizzazione");
  });
});
