// @vitest-environment happy-dom
// Le Impostazioni montate come linguetta della shell (`shellTab`): senza la
// trappola del fuoco della vecchia modale (`release` resta `null`), i gesti dei
// componenti, `revealSetting` e la chiusura durante una rinomina devono restare
// vivi e puliti.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "../host/fake";
import type { InstalledPluginInfo, KnownVault, SettingEntry, SettingValue, ThemeInfo } from "../host/contract";
import { t } from "../i18n/strings";
import type { ShellTabSpec } from "../state/shell-tabs";
import { state } from "../state/store";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import type { SettingsShellTabBridge } from "./settings-tab";

const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  confirm: true,
  file: null as string | null,
  entries: [] as SettingEntry[],
  themes: [] as ThemeInfo[],
  themeId: "fub.serie",
  themeLight: "light" as "light" | "dark",
  preview: null as { id: string; light: "light" | "dark" } | null,
  reloadProvider: vi.fn(async () => {}),
  notify: vi.fn(),
}));

vi.mock("../host/ipc", () => ({
  api: new Proxy(
    {},
    {
      get: (_target, name: string) => (...args: unknown[]) => {
        if (!box.host) throw new Error("host finto non montato");
        const method = box.host.module.api[name as keyof typeof box.host.module.api] as (
          ...values: unknown[]
        ) => unknown;
        const result = method(...args);
        if (name !== "setSetting" && name !== "resetSetting") return result;
        return Promise.resolve(result).then(() => {
          const key = args[0] as string;
          const row = box.entries.find((entry) => entry.spec.key === key);
          if (!row) return;
          row.value = name === "resetSetting" ? row.spec.kind.default : (args[1] as SettingValue);
          row.source = name === "resetSetting" ? "default" : row.spec.scope;
        });
      },
    },
  ),
}));
vi.mock("../theme/theme", () => ({
  CONTRAST_KEY: "appearance.contrast",
  MOTION_KEY: "appearance.motion",
  SERIES_THEME_ID: "fub.serie",
  THEME_KEY: "appearance.theme",
  currentThemeId: () => box.themeId,
  currentThemePreview: () => (box.preview ? { ...box.preview } : null),
  previewTheme: async (id: string, light: "light" | "dark") => {
    box.preview = { id, light };
    document.documentElement.dataset.theme = light;
  },
  cancelThemePreview: async () => {
    box.preview = null;
    document.documentElement.dataset.theme = box.themeLight;
  },
  selectTheme: async (id: string, light: "light" | "dark") => {
    box.preview = null;
    box.themeId = id;
    box.themeLight = light;
    document.documentElement.dataset.theme = light;
    const entry = box.entries.find((candidate) => candidate.spec.key === "appearance.theme");
    if (entry) entry.value = light;
  },
  currentThemeOptions: () => ({ themeId: box.preview?.id ?? box.themeId, options: [] }),
  themeChoices: () => ({ light: box.themeLight }),
  effectiveTheme: (choice: string, dark: boolean) => choice || (dark ? "dark" : "light"),
  currentTheme: () => document.documentElement.dataset.theme ?? "light",
  currentContrast: () => "normal",
  themeSwatch: () => ({}),
  themeCatalog: async () => box.themes,
  themeRejections: () => [],
  reloadThemeCatalog: async () => box.themes,
  linkedTheme: () => null,
  refreshThemeLink: async () => null,
  themeLinkChanged: async () => {},
}));
vi.mock("../host/dialog", () => ({
  confirm: () => Promise.resolve(box.confirm),
  pickFile: () => Promise.resolve(box.file),
  pickFolder: () => Promise.resolve(box.file),
}));
vi.mock("../host/query", () => ({ settings: async () => box.entries }));
vi.mock("../state/kernel", () => ({ onEvent: vi.fn() }));
vi.mock("../ui/commands", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../ui/commands")>();
  return {
    ...actual,
    allCommands: () => [],
    shortcutCommands: () => [],
    keybindingKey: (id: string) => id,
    newKinds: () => ["note"],
    newKindLabel: () => "Nota",
  };
});
vi.mock("../ui/a11y", () => ({ trapFocus: () => () => {} }));
vi.mock("../ui/motion", () => ({
  enterSurface: () => {},
  exitSurface: (_element: HTMLElement, done: () => void) => done(),
}));
vi.mock("../ui/tooltip", () => ({ setTooltip: () => {} }));
vi.mock("../ui/notify", () => ({ notify: box.notify, showBesideField: () => {} }));

const { createFakeHost, developerModeSetting } = await import("../host/fake");
const { mountSettings, revealSetting } = await import("./settings");

function installed(overrides: Partial<InstalledPluginInfo> = {}): InstalledPluginInfo {
  return {
    id: "com.acme.notes",
    name: "Acme Notes",
    mounted: false,
    kind: "component",
    trust: "community",
    permissions: { "fub:read-vault": true },
    installation: "41",
    version: "1.2.3",
    enabled: false,
    consent: "undecided",
    runtime_known: false,
    revoked: false,
    ...overrides,
  };
}

/// Ponte finto per le linguette della shell: segue il ciclo di vita di
/// `state/shell-tabs.ts` (`register`, `mount` su apertura se non già montata,
/// chiusura della `Lifetime` e svuotamento del contenitore su `close` o revoca).
function createFakeShellTab(host: HTMLElement): SettingsShellTabBridge {
  const registry = new Map<string, ShellTabSpec>();
  let mounted: { readonly id: string; readonly life: Lifetime } | null = null;

  const unmount = (id: string): void => {
    if (mounted?.id !== id) return;
    const closing = mounted;
    mounted = null;
    closing.life.close();
    host.replaceChildren();
  };

  return {
    register(id, spec) {
      registry.set(id, spec);
      return () => {
        if (registry.get(id) === spec) registry.delete(id);
        unmount(id);
      };
    },
    open(id) {
      if (mounted?.id === id) return true;
      const spec = registry.get(id);
      if (!spec) return false;
      if (mounted) unmount(mounted.id);
      host.replaceChildren();
      const life = openLifetime();
      mounted = { id, life };
      spec.mount(host, life);
      return true;
    },
    close(id) {
      unmount(id);
    },
  };
}

let teardown: (() => void) | null = null;

function mountInTab(): SettingsShellTabBridge {
  document.body.innerHTML = `
    <button id="open-settings"></button>
    <div id="tab-host"></div>
    <section id="settings-panel" hidden>
      <div id="settings-tabs" role="tablist"></div>
      <button id="settings-close"></button>
      <div id="settings-body"></div>
    </section>`;
  const host = document.querySelector<HTMLElement>("#tab-host")!;
  const shellTab = createFakeShellTab(host);
  teardown = mountSettings(
    { openVault: async () => "opened", reloadProvider: box.reloadProvider },
    undefined,
    { shellTab },
  );
  return shellTab;
}

async function openTabOn(page: string): Promise<SettingsShellTabBridge> {
  const shellTab = mountInTab();
  document.querySelector<HTMLButtonElement>("#open-settings")!.click();
  await vi.waitFor(() => {
    const panel = document.querySelector<HTMLElement>("#settings-panel")!;
    expect(panel.hidden).toBe(false);
    expect(panel.dataset.surface).toBe("tab");
  });
  const button = document.querySelector<HTMLButtonElement>(`#settings-tabs button[data-settings-page="${page}"]`)!;
  if (button.getAttribute("aria-selected") !== "true") button.click();
  await vi.waitFor(() => expect(button.getAttribute("aria-selected")).toBe("true"));
  return shellTab;
}

beforeEach(() => {
  vi.clearAllMocks();
  box.themeId = "fub.serie";
  box.themeLight = "light";
  box.preview = null;
  box.themes = [];
  box.confirm = true;
  box.file = null;
  box.entries = [];
  box.host = createFakeHost();
  state.vaultRoot = "/vault";
});

afterEach(() => {
  teardown?.();
  teardown = null;
  document.body.innerHTML = "";
});

describe("Impostazioni aperte in una linguetta", () => {
  it("installa un componente da file: il percorso arriva a installPlugin e la pagina si ridisegna", async () => {
    const candidate = installed({ installation: "41", enabled: true, consent: "granted", mounted: true });
    box.host = createFakeHost({ installablePlugins: { "/tmp/acme.wasm": candidate } });
    box.file = "/tmp/acme.wasm";
    await openTabOn("componenti");

    const install = await vi.waitFor(() => {
      const button = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
        (candidateBtn) => candidateBtn.textContent === t("settings.components.install.pick"),
      );
      expect(button).not.toBeNull();
      return button!;
    });
    install.click();

    await vi.waitFor(() => {
      expect(box.host!.atGate("installPlugin")).toEqual([{ gate: "installPlugin", args: ["/tmp/acme.wasm"] }]);
      expect(document.querySelector<HTMLInputElement>("#installed-enabled-41")?.checked).toBe(false);
      expect(document.querySelector<HTMLSelectElement>("#installed-consent-41")?.value).toBe("undecided");
    });
    expect(install.isConnected).toBe(false);
  });

  it("rimuove un componente confermato: chiama removeInstalledPlugin e non lascia la card aria-busy", async () => {
    box.host = createFakeHost({ installedPlugins: [installed()] });
    box.confirm = true;
    await openTabOn("componenti");

    const remove = await vi.waitFor(() => {
      const button = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
        (candidateBtn) => candidateBtn.textContent === t("settings.components.remove"),
      );
      expect(button).not.toBeNull();
      return button!;
    });
    remove.click();

    await vi.waitFor(() => {
      expect(box.host!.atGate("removeInstalledPlugin")).toEqual([{ gate: "removeInstalledPlugin", args: ["41"] }]);
      expect(document.querySelector("#installed-enabled-41")).toBeNull();
    });
    expect(document.querySelector('#settings-body [aria-busy="true"]')).toBeNull();
  });

  it("rifiutare la rimozione non chiama nulla e riabilita i controlli", async () => {
    box.host = createFakeHost({ installedPlugins: [installed()] });
    box.confirm = false;
    await openTabOn("componenti");

    const remove = await vi.waitFor(() => {
      const button = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
        (candidateBtn) => candidateBtn.textContent === t("settings.components.remove"),
      );
      expect(button).not.toBeNull();
      return button!;
    });
    remove.click();

    await vi.waitFor(() => {
      expect(remove.isConnected).toBe(false);
      const again = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
        (candidateBtn) => candidateBtn.textContent === t("settings.components.remove"),
      );
      expect(again?.disabled).toBe(false);
    });
    expect(box.host!.atGate("removeInstalledPlugin")).toHaveLength(0);
    expect(document.querySelector('#settings-body [aria-busy="true"]')).toBeNull();
    expect(document.querySelector<HTMLInputElement>("#installed-enabled-41")!.disabled).toBe(false);
    expect(document.querySelector<HTMLSelectElement>("#installed-consent-41")!.disabled).toBe(false);
  });

  it("accendere un componente aggiorna la card senza cambiare pagina", async () => {
    box.host = createFakeHost({
      installedPlugins: [installed({ enabled: false, consent: "granted", mounted: false })],
    });
    await openTabOn("componenti");

    const before = await vi.waitFor(() => {
      const toggle = document.querySelector<HTMLInputElement>("#installed-enabled-41");
      expect(toggle).not.toBeNull();
      return toggle!;
    });
    expect(before.checked).toBe(false);
    expect(document.querySelector("#settings-body")!.textContent).toContain(t("settings.components.runtime.off"));

    before.checked = true;
    before.dispatchEvent(new Event("change", { bubbles: true }));

    await vi.waitFor(() => {
      const after = document.querySelector<HTMLInputElement>("#installed-enabled-41");
      expect(after).not.toBeNull();
      expect(after).not.toBe(before);
      expect(after!.checked).toBe(true);
      expect(after!.disabled).toBe(false);
      expect(document.querySelector("#settings-body")!.textContent).toContain(t("settings.components.runtime.mounted"));
    });
    expect(
      document.querySelector<HTMLElement>('#settings-tabs button[data-settings-page="componenti"]')!.getAttribute("aria-selected"),
    ).toBe("true");
    expect(document.querySelector('#settings-body [aria-busy="true"]')).toBeNull();
    const remove = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
      (candidateBtn) => candidateBtn.textContent === t("settings.components.remove"),
    )!;
    expect(remove.disabled).toBe(true);
  });

  it("da «Temi» aperto, revealSetting('developer.mode') passa ad «Avanzate» e mostra la riga", async () => {
    box.entries = [developerModeSetting(false)];
    box.host = createFakeHost({ settings: box.entries });
    await openTabOn("temi");
    await vi.waitFor(() => expect(document.querySelector("[data-theme-catalog]")).not.toBeNull());

    await revealSetting("developer.mode");

    expect(
      document.querySelector<HTMLElement>('#settings-tabs button[data-settings-page="avanzate"]')!.getAttribute("aria-selected"),
    ).toBe("true");
    const row = document.querySelector<HTMLElement>('#settings-body [data-setting-key="developer.mode"]');
    expect(row).not.toBeNull();
    expect(row!.hidden).toBe(false);
    expect(row!.dataset.flash).toBe("true");
  });

  it("chiudere la linguetta con il campo di rinomina scritto non blocca un pointerdown successivo", async () => {
    const known: KnownVault = {
      root: "/v/Appunti",
      name: "Diario",
      icon: "📓",
      favorite: false,
      last_opened: 0,
      keys_seen: {}, keys_seen_profiles: {},
    } as KnownVault;
    box.host = createFakeHost({ knownVaults: [known] });
    const shellTab = await openTabOn("vault");

    const rename = await vi.waitFor(() => {
      const button = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
        (candidateBtn) => candidateBtn.textContent === t("settings.vault.rename"),
      );
      expect(button).not.toBeNull();
      return button!;
    });
    rename.click();
    const input = document.querySelector<HTMLInputElement>("#settings-body input#vault-name-0")!;
    expect(input).not.toBeNull();
    input.value = "Altro nome";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    shellTab.close("settings");
    expect(document.querySelector<HTMLElement>("#settings-panel")!.hidden).toBe(true);

    const event = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("rinominare un vault tiene l'icona cambiata altrove dopo che la riga è disegnata", async () => {
    const known = { root: "/v/Appunti", name: "Diario", icon: "📓", favorite: false, last_opened: 0, keys_seen: {}, keys_seen_profiles: {} } as KnownVault;
    box.host = createFakeHost({ knownVaults: [known] });
    await openTabOn("vault");
    const rename = await vi.waitFor(() => {
      const button = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
        (candidate) => candidate.textContent === t("settings.vault.rename"),
      );
      expect(button).toBeDefined();
      return button!;
    });
    const { api } = box.host.module;
    // Un'altra finestra ha cambiato l'icona.
    vi.spyOn(api, "knownVaults").mockResolvedValue([{ ...known, icon: "🌿" }]);
    const look = vi.spyOn(api, "setVaultLook");
    rename.click();
    const input = document.querySelector<HTMLInputElement>("#settings-body input#vault-name-0")!;
    input.value = "Altro nome";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(look).toHaveBeenCalledWith(known.root, "🌿", "Altro nome"));
  });
});
