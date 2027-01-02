// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../host/contract";
import { t } from "../i18n/strings";

const mocks = vi.hoisted(() => ({
  setSetting: vi.fn(async () => {}),
  writeRow: vi.fn((_key: string, _attempted: string | null, action: () => Promise<void>) => action()),
  refuseRow: vi.fn(),
  themeId: "fub.serie",
  selectTheme: vi.fn(async () => {}),
  showContextMenu: vi.fn(),
  commands: [] as Array<{ id: string; title: string; run: (() => void) | null }>,
}));

vi.mock("../host/ipc", () => ({
  api: {
    setSetting: mocks.setSetting,
  },
}));

vi.mock("../theme/theme", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../theme/theme")>()),
  currentThemeId: () => mocks.themeId,
  selectTheme: mocks.selectTheme,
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
    mocks.themeId = "fub.serie";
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
    // La luce si sceglie con il tema di serie, non da sola.
    expect(mocks.selectTheme).toHaveBeenCalledWith("fub.serie", "dark");
    expect(mocks.setSetting).not.toHaveBeenCalled();
  });

  it("cards: con un tema installato attivo nessuna luce della serie è quella corrente", () => {
    mocks.themeId = "acme.carta";
    const entry = choiceEntry("appearance.theme", "light", [
      { value: "light", label: "Chiaro" },
      { value: "dark", label: "Scuro" },
    ]);
    const el = renderMappedControl(entry, { key: entry.spec.key, form: "cards", art: "theme" }, "setting-appearance.theme")!;
    document.body.append(el);
    const cards = [...el.querySelectorAll<HTMLButtonElement>(".setting-card")];
    expect(cards.map((c) => c.getAttribute("aria-checked"))).toEqual(["false", "false"]);
    // Si torna alla serie anche con la luce che era già salvata.
    cards[0]!.click();
    expect(mocks.selectTheme).toHaveBeenCalledWith("fub.serie", "light");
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

  it("cards: editor.default-mode nasconde la scelta duplicata blocks e accende live_preview", () => {
    const entry = choiceEntry("editor.default-mode", "blocks", [
      { value: "live_preview", label: "Scrittura" },
      { value: "source", label: "Sorgente" },
      { value: "reading", label: "Lettura" },
      { value: "blocks", label: "Scrittura" },
    ]);
    const el = renderMappedControl(
      entry,
      { key: "editor.default-mode", form: "cards", art: "tx", face: "mode" },
      "setting-editor.default-mode",
    )!;
    const cards = [...el.querySelectorAll<HTMLButtonElement>(".setting-card")];
    expect(cards).toHaveLength(3);
    expect(el.dataset.n).toBe("3");
    const labels = cards.map((card) => card.querySelector(".setting-card-label")?.textContent);
    expect(new Set(labels).size).toBe(3);
    expect(cards.map((card) => card.dataset.choice)).toEqual(["live_preview", "source", "reading"]);
    expect(cards.find((card) => card.dataset.choice === "live_preview")?.getAttribute("aria-checked")).toBe("true");
    expect(cards.filter((card) => card.getAttribute("aria-checked") === "true")).toHaveLength(1);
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
    items[1].run();
    expect(mocks.setSetting).toHaveBeenCalledWith("locale.language", "en");
  });

  it("pick: nel menu vero la scelta di adesso ha la spunta, e un clic su un'altra la scrive", async () => {
    const { showContextMenu } = await vi.importActual<typeof import("../ui/menu")>("../ui/menu");
    mocks.showContextMenu.mockImplementationOnce(showContextMenu);
    const entry = choiceEntry("locale.language", "it", [
      { value: "it", label: "Italiano" },
      { value: "en", label: "English" },
    ]);
    const el = renderMappedControl(entry, { key: entry.spec.key, form: "pick" }, "setting-locale.language")!;
    document.body.append(el);
    el.click();
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    expect(rows.map((row) => row.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    rows[1]!.click();
    expect(mocks.setSetting).toHaveBeenCalledWith("locale.language", "en");
  });

  it("pick: nasconde scelte duplicate, usa optionLabel e segnala un valore fuori dalle scelte", () => {
    const dup = choiceEntry("editor.default-mode", "blocks", [
      { value: "live_preview", label: "Scrittura" },
      { value: "source", label: "Sorgente" },
      { value: "reading", label: "Lettura" },
      { value: "blocks", label: "Scrittura" },
    ]);
    const dupBtn = renderMappedControl(dup, { key: dup.spec.key, form: "pick" }, "setting-editor.default-mode")!;
    expect(dupBtn.querySelector(".setting-pick-label")?.textContent).toBe("Scrittura");
    dupBtn.click();
    const [, dupItems] = mocks.showContextMenu.mock.calls[0]!;
    expect(dupItems).toHaveLength(3);
    expect(dupItems.map((i: { label: string }) => i.label)).toEqual(["Scrittura", "Sorgente", "Lettura"]);
    expect(dupItems[0].checked).toBe(true);

    const emptyLabel = choiceEntry("appearance.frame-rate", "", [
      { value: "", label: "" },
      { value: "60", label: "60 fps" },
    ]);
    const emptyBtn = renderMappedControl(emptyLabel, { key: emptyLabel.spec.key, form: "pick" }, "setting-fr-empty")!;
    expect(emptyBtn.querySelector(".setting-pick-label")?.textContent).toBe(t("settings.as_system"));
    emptyBtn.click();
    const [, emptyItems] = mocks.showContextMenu.mock.calls[1]!;
    expect(emptyItems[0].label).toBe(t("settings.as_system"));

    const offChoices = choiceEntry("appearance.frame-rate", "999", [
      { value: "60", label: "60 fps" },
      { value: "120", label: "120 fps" },
    ]);
    const offBtn = renderMappedControl(offChoices, { key: offChoices.spec.key, form: "pick" }, "setting-fr-off")!;
    expect(offBtn.querySelector(".setting-pick-label")?.textContent).toBe(t("settings.off_choices", { value: "999" }));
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

  it("step: clic rapidi con salvataggio fermo, digitazione + FrecciaSu e ripartenza dal minimo", () => {
    mocks.setSetting.mockImplementation(() => new Promise(() => {}));
    try {
      // Due clic su «+» partono dall'ultimo valore chiesto: 14 -> 15 -> 16.
      const twice = renderMappedControl(
        numberEntry("appearance.body", 14, 12, 28),
        { key: "appearance.body", form: "step" },
        "setting-body-twice",
      )!;
      document.body.append(twice);
      const twicePlus = twice.querySelector<HTMLButtonElement>('[data-step="plus"]')!;
      twicePlus.click();
      twicePlus.click();
      expect(mocks.setSetting).toHaveBeenLastCalledWith("appearance.body", 16);
      expect(twice.querySelector<HTMLInputElement>(".setting-step-input")!.value).toBe("16");

      // «+» poi «−» torna al valore iniziale (14), non un passo sotto.
      mocks.setSetting.mockClear();
      const back = renderMappedControl(
        numberEntry("appearance.body", 14, 12, 28),
        { key: "appearance.body", form: "step" },
        "setting-body-back",
      )!;
      document.body.append(back);
      back.querySelector<HTMLButtonElement>('[data-step="plus"]')!.click();
      back.querySelector<HTMLButtonElement>('[data-step="minus"]')!.click();
      expect(mocks.setSetting).toHaveBeenLastCalledWith("appearance.body", 14);
      expect(back.querySelector<HTMLInputElement>(".setting-step-input")!.value).toBe("14");

      // Digitato «15» poi ArrowUp su una voce con passo 1 -> 16.
      mocks.setSetting.mockClear();
      const typed = renderMappedControl(
        numberEntry("appearance.body", 14, 12, 28),
        { key: "appearance.body", form: "step" },
        "setting-body-typed",
      )!;
      document.body.append(typed);
      const typedInput = typed.querySelector<HTMLInputElement>(".setting-step-input")!;
      typedInput.value = "15";
      typedInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
      expect(mocks.setSetting).toHaveBeenLastCalledWith("appearance.body", 16);
      expect(typedInput.value).toBe("16");

      // Dal minimo, «+» riaccende «−» così «+» poi «−» funziona senza ridisegno.
      mocks.setSetting.mockClear();
      const atMin = renderMappedControl(
        numberEntry("appearance.body", 12, 12, 28),
        { key: "appearance.body", form: "step" },
        "setting-body-min",
      )!;
      document.body.append(atMin);
      const minMinus = atMin.querySelector<HTMLButtonElement>('[data-step="minus"]')!;
      const minPlus = atMin.querySelector<HTMLButtonElement>('[data-step="plus"]')!;
      expect(minMinus.disabled).toBe(true);
      minPlus.click();
      expect(minMinus.disabled).toBe(false);
      expect(mocks.setSetting).toHaveBeenLastCalledWith("appearance.body", 13);
      minMinus.click();
      expect(mocks.setSetting).toHaveBeenLastCalledWith("appearance.body", 12);
      expect(atMin.querySelector<HTMLInputElement>(".setting-step-input")!.value).toBe("12");
    } finally {
      mocks.setSetting.mockImplementation(async () => {});
    }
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
