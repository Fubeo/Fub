// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "../host/fake";
import type { BundleInfo, InstalledPluginInfo, SettingEntry, SettingValue, ThemeInfo } from "../host/contract";
import { state } from "../state/store";
import { permissionKey } from "../ui/permissions";
import { pageIdForEntry } from "./settings-nav";

const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  confirm: true,
  /// Le domande fatte alla modale di conferma, nell'ordine.
  asked: [] as string[],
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
  // Il tema collegato (PA T37): qui nessuna cartella è collegata.
  linkedTheme: () => null,
  refreshThemeLink: async () => null,
  themeLinkChanged: async () => {},
}));
vi.mock("../host/dialog", () => ({
  confirm: (message: string) => {
    box.asked.push(message);
    return Promise.resolve(box.confirm);
  },
  pickFile: () => Promise.resolve(box.file),
  pickFolder: () => Promise.resolve(box.file),
}));
vi.mock("../host/query", () => ({ settings: async () => box.entries }));
vi.mock("../state/kernel", () => ({ onEvent: vi.fn() }));
vi.mock("../ui/commands", async (importOriginal) => {
  // La porta della riga di un componente è quella vera: la registra il
  // pannello, la chiama chi dice «Accendi…».
  const actual = await importOriginal<typeof import("../ui/commands")>();
  return {
    allCommands: () => [],
    shortcutCommands: () => [],
    keybindingKey: (id: string) => id,
    newKinds: () => ["note"],
    newKindLabel: () => "Nota",
    registerComponentRow: actual.registerComponentRow,
    registerSettingRow: actual.registerSettingRow,
    showComponent: actual.showComponent,
  };
});
vi.mock("../ui/a11y", () => ({ trapFocus: () => () => {} }));
vi.mock("../ui/motion", () => ({
  enterSurface: () => {},
  exitSurface: (_element: HTMLElement, done: () => void) => done(),
}));
vi.mock("../ui/tooltip", () => ({ setTooltip: () => {} }));
vi.mock("../ui/notify", () => ({ notify: box.notify }));

// Questi import devono seguire i mock issati: il test verifica il seam
// sostituibile e un import statico legherebbe settings all'IPC reale.
const { createFakeHost } = await import("../host/fake");
const { mountSettings } = await import("./settings");
const { showComponent } = await import("../ui/commands");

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

function bundled(overrides: Partial<BundleInfo> = {}): BundleInfo {
  return {
    id: "fub.search",
    name: "Search",
    mounted: true,
    kind: "component",
    trust: "core",
    permissions: {},
    ...overrides,
  };
}

function grantedReadPermission(id: string): SettingEntry {
  const key = permissionKey(id, "fub:read-vault");
  return {
    spec: {
      key,
      label: key,
      description: "",
      group: "permissions",
      scope: "machine",
      kind: { kind: "toggle", default: false },
      program_writable: false,
    },
    value: true,
    source: "machine",
  };
}

async function openComponents(): Promise<void> {
  document.body.innerHTML = `
    <button id="open-settings"></button>
    <section id="settings-panel" hidden>
      <div id="settings-tabs" role="tablist">
        <button data-tab="settings"></button>
        <button data-tab="components"></button>
        <button data-tab="shortcuts"></button>
        <button data-tab="vault"></button>
      </div>
      <button id="settings-close"></button>
      <div id="settings-body"></div>
    </section>`;
  mountSettings({ openVault: async () => "opened", reloadProvider: box.reloadProvider });
  document.querySelector<HTMLButtonElement>("#open-settings")!.click();
  document.querySelector<HTMLButtonElement>('button[data-settings-page="componenti"]')!.click();
  await vi.waitFor(() => {
    expect(document.querySelector("#settings-body #installed-enabled-41, #settings-body button")).not.toBeNull();
  });
}

function choiceEntry(key: string, value: string, options: string[]): SettingEntry {
  return {
    spec: {
      key,
      label: key,
      description: "",
      group: "Appearance",
      scope: "vault",
      kind: {
        kind: "choice",
        default: options[0] ?? "",
        options: options.map((option) => ({ value: option, label: option })),
      },
      program_writable: false,
    },
    value,
    source: "default",
  };
}

function theme(id: string, lights: Array<"light" | "dark">): ThemeInfo {
  return {
    manifest: {
      id,
      name: id,
      version: "1.0.0",
      engine: "theme-1",
      lights,
      asset_namespace: `theme://${id}/`,
      motion: [],
    },
    trust: id === "fub.serie" ? "core" : "community",
  };
}

async function openSettings(entries: SettingEntry[], themes: ThemeInfo[] = [], host?: FakeHost, pageId?: string): Promise<void> {
  document.body.innerHTML = `
    <button id="open-settings"></button>
    <section id="settings-panel" hidden>
      <div id="settings-tabs"><button data-tab="settings"></button></div>
      <button id="settings-close"></button>
      <div id="settings-body"></div>
    </section>`;
  box.entries = entries;
  box.themes = themes;
  document.documentElement.dataset.theme = box.themeLight;
  box.host = host ?? createFakeHost({ settings: entries });
  mountSettings({ openVault: async () => "opened", reloadProvider: box.reloadProvider });
  document.querySelector<HTMLButtonElement>("#open-settings")!.click();
  const targetPage = pageId ?? (themes.length > 0 ? "temi" : entries[0] ? pageIdForEntry(entries[0]) : "temi");
  await vi.waitFor(() => expect(document.querySelector(`button[data-settings-page="${targetPage}"]`)).not.toBeNull());
  document.querySelector<HTMLButtonElement>(`button[data-settings-page="${targetPage}"]`)!.click();
  await vi.waitFor(() => {
    expect(document.querySelector('[role="radiogroup"], [data-profile-scope]')).not.toBeNull();
  });
}

beforeEach(() => {
  document.querySelector<HTMLButtonElement>("#settings-close")?.click();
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

describe("inventario dei componenti installati", () => {
  it("mostra un'installazione negata senza nascondere il bundle ufficiale omonimo", async () => {
    box.host = createFakeHost({
      bundles: [bundled({ id: "com.acme.notes", name: "Official Notes", permissions: { "fub:read-vault": true } })],
      installedPlugins: [installed({ consent: "denied", runtime_known: false })],
    });

    await openComponents();

    const text = document.querySelector("#settings-body")!.textContent ?? "";
    expect(text).toContain("Official Notes");
    expect(text).toContain("Acme Notes");
    expect(document.querySelector<HTMLSelectElement>("#installed-consent-41")!.value).toBe("denied");
    expect(text).toContain("Non attivo");
  });

  it("mantiene visibili i metadata senza un vault o un inventario runtime leggibile", async () => {
    state.vaultRoot = "";
    box.host = createFakeHost({
      installedPlugins: [installed({ enabled: false, consent: "denied", mounted: true, runtime_known: true })],
    });
    box.host.fault("listBundles", "nessun vault aperto");

    await openComponents();

    expect(document.querySelector("#settings-body")!.textContent).toContain("Acme Notes");
    expect(document.querySelector<HTMLSelectElement>("#installed-consent-41")!.value).toBe("denied");
    expect(document.querySelector("#settings-body")!.textContent).toContain("Non attivo");
  });

  it("un inventario installato illeggibile non nasconde i controlli nativi", async () => {
    box.host = createFakeHost({ bundles: [bundled({ permissions: { "fub:read-vault": true } })] });
    box.host.fault("listInstalledPlugins", "inventario illeggibile");
    await openComponents();

    await vi.waitFor(() => expect(document.getElementById("component-fub.search")).not.toBeNull());
    const native = document.getElementById("component-fub.search") as HTMLInputElement;
    expect(native.checked).toBe(true);
    expect(native.getAttribute("aria-disabled")).toBeNull();
    expect(document.querySelector('[data-bundle-permissions="fub.search"]')).not.toBeNull();
    expect(document.getElementById("installed-enabled-41")).toBeNull();
  });

  it("conserva il grant granulare di un'installazione montata con claim corrispondente", async () => {
    const plugin = installed({ enabled: true, consent: "granted", mounted: true, runtime_known: true });
    box.entries = [grantedReadPermission(plugin.id)];
    box.host = createFakeHost({ bundles: [plugin], installedPlugins: [plugin] });
    await openComponents();

    const permission = document.getElementById(`permission-${box.entries[0].spec.key}`) as HTMLInputElement | null;
    expect(permission?.checked).toBe(true);
    expect(permission?.disabled).toBe(false);
    expect(document.querySelector(`[data-bundle-permissions="${plugin.id}"]`)).toBeNull();
  });

  it("un componente di Fub ha il nome della lingua del vault, e l'identificativo solo dentro i permessi (UX-103)", async () => {
    const bundle = bundled({ id: "fub.trash", name: "Trash", permissions: { "fub:read-vault": true } });
    box.host = createFakeHost({ bundles: [bundle] });
    await openComponents();

    const card = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-bundle-permissions="fub.trash"]');
      expect(found).not.toBeNull();
      return found!;
    });
    const text = card.querySelector<HTMLElement>(".setting-text")!;
    expect(text.querySelector(".setting-label")!.textContent).toBe("Cestino");
    expect(text.textContent).not.toContain("fub.trash");
    expect(text.textContent).not.toContain("Trash");
    expect(card.querySelector(".settings-details-body")!.textContent).toContain("Identificativo del componente: fub.trash");
  });

  it("un riquadro dei permessi aperto resta aperto dopo la scrittura del suo interruttore", async () => {
    const bundle = bundled({ id: "fub.graph", permissions: { "fub:read-vault": true } });
    box.entries = [grantedReadPermission(bundle.id)];
    box.host = createFakeHost({ bundles: [bundle], settings: box.entries });
    await openComponents();

    const details = document.querySelector<HTMLDetailsElement>("details.settings-details")!;
    expect(details.open).toBe(false);
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    const input = document.getElementById(`permission-${box.entries[0]!.spec.key}`) as HTMLInputElement;
    input.checked = false;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(box.entries[0]!.value).toBe(false));
    await vi.waitFor(() => {
      const again = document.querySelector<HTMLDetailsElement>("details.settings-details")!;
      expect(again).not.toBe(details);
      expect(again.open).toBe(true);
    });
  });

  it("una voce del catalogo dice a parole che cos'è e che cosa può fare", async () => {
    box.host = createFakeHost({ installedPlugins: [] });
    const entry = {
      id: "acme.x", name: "Voce", version: "1.0.0", kind: "plugin", provenance: "Acme", license: "MIT",
      compatible: ">=1", digest: "d", size: "1", abi: "1", permissions: ["acme:nuovo", "fub:camera"], revoked: false,
    };
    vi.spyOn(box.host.module.api, "catalogSearch").mockResolvedValue(
      [entry, { ...entry, id: "acme.y", kind: "theme", permissions: [] }] as never);
    await openComponents();
    document.querySelector<HTMLButtonElement>(".settings-catalog .settings-actions button")!.click();
    await vi.waitFor(() => expect(document.querySelectorAll("[data-catalog-entry]")).toHaveLength(2));
    const [plugin, theme] = [...document.querySelectorAll("[data-catalog-entry]")];
    expect(plugin!.querySelector(".setting-label")!.textContent).toBe("Voce · 1.0.0 · Componente");
    expect(theme!.querySelector(".setting-label")!.textContent).toBe("Voce · 1.0.0 · Tema");
    expect(plugin!.textContent).toContain(
      "Permessi: Può usare la fotocamera. acme:nuovo: Questa versione di Fub non conosce questo permesso");
    expect(plugin!.textContent).not.toContain("fub:camera");
  });

  it("una voce del catalogo fa una cosa per volta, e una rinuncia la libera", async () => {
    box.host = createFakeHost({ installedPlugins: [installed()] });
    const api = box.host.module.api;
    const found = {
      id: installed().id, name: "Voce", version: "1.0.0", kind: "plugin", provenance: "Acme", license: "MIT",
      compatible: true, digest: "d", size: 1, abi: "1", permissions: [], revoked: false,
    };
    vi.spyOn(api, "catalogSearch").mockResolvedValue([found] as never);
    let finish = (): void => {};
    const update = vi.spyOn(api, "catalogUpdate").mockImplementation(
      () => new Promise((resolve) => { finish = () => resolve(undefined as never); }));
    const rollback = vi.spyOn(api, "catalogRollback").mockResolvedValue(undefined as never);
    await openComponents();
    const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("[data-catalog-entry] button")];
    const search = () => document.querySelector<HTMLButtonElement>(".settings-catalog .settings-actions button")!.click();
    search();
    await vi.waitFor(() => expect(buttons()).toHaveLength(2));

    box.confirm = false;
    buttons()[0]!.click();
    expect(buttons().map((button) => button.disabled)).toEqual([true, true]);
    await vi.waitFor(() => expect(buttons().map((button) => button.disabled)).toEqual([false, false]));
    expect(update).not.toHaveBeenCalled();

    box.confirm = true;
    box.file = "/voce.wasm";
    buttons()[0]!.click();
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    // Una ricerca rifatta intanto non riapre la voce.
    search();
    await vi.waitFor(() => expect(buttons()).toHaveLength(2));
    expect(buttons().map((button) => button.disabled)).toEqual([true, true]);
    buttons()[1]!.dispatchEvent(new Event("click"));
    await Promise.resolve();
    expect(rollback).not.toHaveBeenCalled();
    finish();
    await vi.waitFor(() => expect(document.querySelector("[data-catalog-entry]")).toBeNull());
    box.file = null;
  });

  it("un'installazione in collisione non prende i controlli permission dell'official", async () => {
    const plugin = installed();
    const official = bundled({ id: plugin.id, permissions: plugin.permissions });
    box.entries = [grantedReadPermission(plugin.id)];
    box.host = createFakeHost({ bundles: [official], installedPlugins: [plugin] });
    await openComponents();

    const permissionId = `permission-${box.entries[0].spec.key}`;
    const controls = [...document.querySelectorAll<HTMLInputElement>("input")].filter((input) => input.id === permissionId);
    expect(controls).toHaveLength(1);
    expect(controls[0].checked).toBe(true);
    expect(document.querySelector(`[data-bundle-permissions="${plugin.id}"]`)).not.toBeNull();
    expect(document.getElementById("installed-enabled-41")).not.toBeNull();
  });

  it("a signed revocation displays provenance and cannot enable or mount", async () => {
    const revoked = installed({
      revoked: true, enabled: true, mounted: true,
      catalog: { key_id: "release-key", generation: "9007199254740993",
        publisher: "Acme", url: "https://acme.test/plugin", license: "MIT", compatible: ">=0.1" },
      revocation: { key_id: "revocation-key", generation: "9007199254740994",
        publisher: "Acme", url: "https://acme.test/feed", license: "MIT", compatible: ">=0.1" },
    });
    box.host = createFakeHost({ installedPlugins: [revoked] });
    await openComponents();
    const enabled = document.querySelector<HTMLInputElement>("#installed-enabled-41")!;
    expect(enabled.disabled).toBe(true);
    expect(enabled.checked).toBe(false);
    expect(document.querySelector("#settings-body")?.textContent).toContain("revocation-key");
    expect(document.querySelector("#settings-body")?.textContent).toContain("9007199254740994");
    await expect(box.host.module.api.setInstalledPluginEnabled("41", true))
      .rejects.toMatchObject({ kind: "permission_denied" });
    const [plugin] = await box.host.module.api.listInstalledPlugins("/vault");
    expect(plugin.mounted).toBe(false);
  });

  it("abilitazione e consenso restano scelte distinte e solo insieme montano il runtime", async () => {
    box.host = createFakeHost({ installedPlugins: [installed()] });
    await openComponents();

    const enabled = document.querySelector<HTMLInputElement>("#installed-enabled-41")!;
    enabled.checked = true;
    enabled.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(async () => {
      const [plugin] = await box.host!.module.api.listInstalledPlugins("/vault");
      expect(plugin).toMatchObject({ enabled: true, consent: "undecided", mounted: false });
    });

    const consent = document.querySelector<HTMLSelectElement>("#installed-consent-41")!;
    consent.value = "granted";
    consent.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(async () => {
      const [plugin] = await box.host!.module.api.listInstalledPlugins("/vault");
      expect(plugin).toMatchObject({ enabled: true, consent: "granted", mounted: true });
    });
  });
  it("concedere il consenso chiede prima, elencando i permessi; un no non concede niente", async () => {
    box.host = createFakeHost({ installedPlugins: [installed()] });
    box.asked = [];
    box.confirm = false;
    await openComponents();

    const consent = document.querySelector<HTMLSelectElement>("#installed-consent-41")!;
    consent.value = "granted";
    consent.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(box.asked.length).toBe(1));
    expect(box.asked[0]).toContain("•");
    await vi.waitFor(() => expect(consent.value).toBe("undecided"));
    const [plugin] = await box.host.module.api.listInstalledPlugins("/vault");
    expect(plugin).toMatchObject({ consent: "undecided", mounted: false });
    box.confirm = true;
  });

  it("dopo una mutazione fallita rilegge la scelta autorevole senza lasciare il controllo ottimista", async () => {
    box.host = createFakeHost({ installedPlugins: [installed({ consent: "denied" })] });
    const repair = box.host.fault("setInstalledPluginConsent", "disco non scrivibile");
    await openComponents();

    const consent = document.querySelector<HTMLSelectElement>("#installed-consent-41")!;
    consent.value = "granted";
    consent.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => {
      expect(box.notify).toHaveBeenCalled();
      expect(document.querySelector<HTMLSelectElement>("#installed-consent-41")!.value).toBe("denied");
    });
    const [plugin] = await box.host.module.api.listInstalledPlugins("/vault");
    expect(plugin.consent).toBe("denied");
    expect(box.reloadProvider).toHaveBeenCalled();
    repair();
  });

  it("installa soltanto il file scelto e lascia il nuovo componente spento e senza consenso", async () => {
    const candidate = installed({ installation: "41", enabled: true, consent: "granted", mounted: true });
    box.host = createFakeHost({ installablePlugins: { "/tmp/acme.wasm": candidate } });
    await openComponents();

    let install = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
      (button) => button.textContent?.includes("Scegli file"),
    )!;
    install.click();
    await vi.waitFor(() => expect(install.isConnected).toBe(false));
    expect(box.host.atGate("installPlugin")).toHaveLength(0);

    box.file = "/tmp/acme.wasm";
    install = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
      (button) => button.textContent?.includes("Scegli file"),
    )!;
    install.click();
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLInputElement>("#installed-enabled-41")?.checked).toBe(false);
      expect(document.querySelector<HTMLSelectElement>("#installed-consent-41")?.value).toBe("undecided");
    });
    const [plugin] = await box.host.module.api.listInstalledPlugins("/vault");
    expect(plugin).toMatchObject({ enabled: false, consent: "undecided", mounted: false });
  });

  it("rimuove solo dopo conferma, dichiara la conservazione dati e non ridisegna una superficie chiusa", async () => {
    box.host = createFakeHost({ installedPlugins: [installed()] });
    await openComponents();

    let remove = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
      (button) => button.textContent === "Togli",
    )!;
    box.confirm = false;
    remove.click();
    await vi.waitFor(() => expect(remove.isConnected).toBe(false));
    expect(box.host.atGate("removeInstalledPlugin")).toHaveLength(0);

    box.confirm = true;
    remove = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
      (button) => button.textContent === "Togli",
    )!;
    remove.click();
    await vi.waitFor(() => expect(box.host!.atGate("removeInstalledPlugin")).toHaveLength(1));
    document.querySelector<HTMLButtonElement>("#settings-close")!.click();
    await vi.waitFor(async () => {
      expect(await box.host!.module.api.listInstalledPlugins("/vault")).toEqual([]);
      expect(document.querySelector<HTMLElement>("#settings-panel")!.hidden).toBe(true);
    });
  });
  it("la scheda dice le parole del lessico: Acceso, e Togli spento con la sua frase", async () => {
    box.host = createFakeHost({ installedPlugins: [installed({ enabled: true })] });
    await openComponents();

    expect(document.querySelector<HTMLLabelElement>('label[for="installed-enabled-41"]')?.textContent).toBe("Acceso");
    const remove = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
      (button) => button.textContent === "Togli",
    )!;
    expect(remove.disabled).toBe(true);
    const hint = document.getElementById(remove.getAttribute("aria-describedby")!);
    expect(hint?.textContent).toBe("Spegni il componente prima di toglierlo.");
    const body = document.querySelector("#settings-body")!.textContent!;
    expect(body).toContain("Toglie l'installazione; i suoi dati restano nel vault.");
    expect(body).toContain("È distinto da acceso e spento:");
    expect(body).not.toMatch(/Abilitato|Disabilita|Rimuov/u);
  });

  it("un interruttore che non cambia lo dice con le parole del lessico", async () => {
    box.host = createFakeHost({ installedPlugins: [installed()] });
    await openComponents();
    vi.spyOn(box.host.module.api, "setInstalledPluginEnabled").mockRejectedValueOnce(new Error("disco pieno"));

    const enabled = document.querySelector<HTMLInputElement>("#installed-enabled-41")!;
    enabled.checked = true;
    enabled.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() =>
      expect(box.notify).toHaveBeenCalledWith(expect.stringMatching(/^Componente non acceso né spento: .*disco pieno/u), "guasto"),
    );
  });

  it("lascia scadere il ridisegno di una mutazione ancora in volo quando il pannello chiude", async () => {
    box.host = createFakeHost({ installedPlugins: [installed()] });
    const releaseMutation = box.host.throttle("setInstalledPluginEnabled");
    await openComponents();

    const enabled = document.querySelector<HTMLInputElement>("#installed-enabled-41")!;
    enabled.checked = true;
    enabled.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(box.host!.atGate("setInstalledPluginEnabled")).toHaveLength(1));
    expect(enabled.disabled).toBe(true);

    document.querySelector<HTMLButtonElement>("#settings-close")!.click();
    releaseMutation();
    await vi.waitFor(async () => {
      const [plugin] = await box.host!.module.api.listInstalledPlugins("/vault");
      expect(plugin.enabled).toBe(true);
      expect(document.querySelector<HTMLElement>("#settings-panel")!.hidden).toBe(true);
    });
  });

});

describe("settings profile boundary", () => {
  it("exports and reimports opaque profile JSON without parsing it in the shell", async () => {
    const entries = [choiceEntry("appearance.theme", "light", ["light", "dark"])];
    const host = createFakeHost({ settings: entries });
    const payload = '{ "schema": 1, "name": "Default", "values": { "future.key": { "nested": [1, "opaque"] } } }';
    vi.spyOn(host.module.api, "settingsProfiles").mockResolvedValue({ active: "Default", names: ["Default"] });
    vi.spyOn(host.module.api, "exportSettingsProfile").mockResolvedValue(payload);
    const imported = vi.spyOn(host.module.api, "importSettingsProfile").mockResolvedValue(undefined);
    await openSettings(entries, [theme("fub.serie", ["light", "dark"])], host, "avanzate");

    const machine = document.querySelector<HTMLElement>('[data-profile-scope="machine"]')!;
    expect(machine.querySelector("[role=heading]")?.textContent).toBe("Profili delle impostazioni della macchina");
    const action = (label: string) => [...machine.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === label,
    )!;
    action("Esporta il profilo scelto come JSON").click();
    const json = machine.querySelector<HTMLTextAreaElement>('textarea[aria-label="JSON del profilo"]')!;
    await vi.waitFor(() => expect(json.value).toBe(payload));
    expect(machine.querySelector('[role="status"]')?.textContent).toContain("pronto da copiare");
    action("Importa il JSON incollato").click();
    await vi.waitFor(() => expect(imported).toHaveBeenCalledWith("machine", payload, undefined));
  });

  it("mostra il profilo predefinito col nome della lingua, e sceglie ancora il suo id", async () => {
    const entries = [choiceEntry("appearance.theme", "light", ["light", "dark"])];
    const host = createFakeHost({ settings: entries });
    vi.spyOn(host.module.api, "settingsProfiles").mockResolvedValue({ active: "Default", names: ["Default", "Lavoro"] });
    await openSettings(entries, [theme("fub.serie", ["light", "dark"])], host, "avanzate");

    const machine = document.querySelector<HTMLElement>('[data-profile-scope="machine"]')!;
    expect(machine.textContent).toContain("Attivo: Predefinito");
    expect(machine.textContent).not.toContain("Default");
    const choice = machine.querySelector<HTMLSelectElement>('select[aria-label="Profilo"]')!;
    expect([...choice.options].map((option) => [option.value, option.textContent])).toEqual([
      ["Default", "Predefinito"],
      ["Lavoro", "Lavoro"],
    ]);
  });

  it("un cambio che l'host rifiuta dice che cosa non è riuscito, non il suo messaggio in inglese", async () => {
    const entries = [choiceEntry("appearance.theme", "light", ["light", "dark"])];
    const host = createFakeHost({ settings: entries });
    vi.spyOn(host.module.api, "settingsProfiles").mockResolvedValue({ active: "Default", names: ["Default", "Lavoro"] });
    vi.spyOn(host.module.api, "switchSettingsProfile").mockRejectedValue({ kind: "bad_args", message: "unknown profile `Lavoro`" });
    await openSettings(entries, [theme("fub.serie", ["light", "dark"])], host, "avanzate");

    const machine = document.querySelector<HTMLElement>('[data-profile-scope="machine"]')!;
    [...machine.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Cambia profilo")!.click();
    await vi.waitFor(() => expect(machine.querySelector('[role="status"]')?.textContent).toBe(
      "Profilo non modificato: la richiesta non era valida",
    ));
  });

  it("una lettura dei profili che fallisce dice perché, senza il messaggio del kernel", async () => {
    const entries = [choiceEntry("appearance.theme", "light", ["light", "dark"])];
    const host = createFakeHost({ settings: entries });
    vi.spyOn(host.module.api, "settingsProfiles").mockRejectedValue({ kind: "internal", message: "il registro dei profili non si legge" });
    await openSettings(entries, [theme("fub.serie", ["light", "dark"])], host, "avanzate");

    const machine = document.querySelector<HTMLElement>('[data-profile-scope="machine"]')!;
    await vi.waitFor(() => expect(machine.textContent).toContain(
      "Profili non disponibili: si è verificato un problema imprevisto",
    ));
    expect(machine.textContent).not.toContain("registro");
  });
});

describe("radiogroup del tema e della luce", () => {
  it("mantiene il roving e attiva frecce, Home e End nel catalogo", async () => {
    const entries = [choiceEntry("appearance.theme", "light", ["light", "dark"])];
    await openSettings(entries, [theme("org.fub.paper", ["light", "dark"])]);

    // Una card per tema: Scrittoio, sempre primo, e il tema installato.
    const catalog = document.querySelector<HTMLElement>('[data-theme-catalog]')!;
    const radios = [...catalog.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map((radio) => radio.dataset.themeId)).toEqual(["fub.serie", "org.fub.paper"]);
    expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1]);
    expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["true", "false"]);

    radios[0]!.focus();
    const right = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    radios[0]!.dispatchEvent(right);
    expect(right.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(radios[1]);
    expect(radios.map((radio) => radio.tabIndex)).toEqual([-1, 0]);
    expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["false", "true"]);

    const end = new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true });
    radios[1]!.dispatchEvent(end);
    expect(document.activeElement).toBe(radios[1]);
    const home = new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true });
    radios[1]!.dispatchEvent(home);
    expect(document.activeElement).toBe(radios[0]);
    expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1]);
    expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["true", "false"]);

    await vi.waitFor(() => {
      const current = document.querySelector<HTMLElement>('[data-theme-catalog]')!;
      const currentRadios = [...current.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
      expect(currentRadios.filter((radio) => radio.tabIndex === 0)).toHaveLength(1);
      expect(currentRadios.filter((radio) => radio.getAttribute("aria-checked") === "true")).toHaveLength(1);
    });
  });

  it("prova senza persistere, annulla al tema precedente e applica solo su richiesta", async () => {
    const entries = [choiceEntry("appearance.theme", "light", ["light", "dark"])];
    await openSettings(entries, [
      theme("org.fub.paper", ["dark"]),
    ]);

    const catalog = document.querySelector<HTMLElement>('[data-theme-catalog]')!;
    const radios = [...catalog.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const paperDark = radios.find(
      (radio) =>
        radio.dataset.themeId === "org.fub.paper",
    )!;
    paperDark.click();

    await vi.waitFor(() => {
      expect(box.preview).toEqual({ id: "org.fub.paper", light: "dark" });
      expect(document.documentElement.dataset.theme).toBe("dark");
    });
    expect(box.themeId).toBe("fub.serie");
    expect(box.themeLight).toBe("light");
    expect(entries[0]!.value).toBe("light");

    const cancel = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
      (button) => button.textContent === "Annulla anteprima",
    )!;
    cancel.click();
    await vi.waitFor(() => {
      expect(box.preview).toBeNull();
      expect(document.documentElement.dataset.theme).toBe("light");
    });
    expect(box.themeId).toBe("fub.serie");
    expect(entries[0]!.value).toBe("light");

    const currentCatalog = document.querySelector<HTMLElement>('[data-theme-catalog]')!;
    const currentPaperDark = [...currentCatalog.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
      (radio) =>
        radio.dataset.themeId === "org.fub.paper",
    )!;
    currentPaperDark.click();
    await vi.waitFor(() =>
      expect(box.preview).toEqual({ id: "org.fub.paper", light: "dark" }),
    );

    const apply = [...document.querySelectorAll<HTMLButtonElement>("#settings-body button")].find(
      (button) => button.textContent === "Applica tema",
    )!;
    apply.click();
    await vi.waitFor(() => {
      expect(box.preview).toBeNull();
      expect(box.themeId).toBe("org.fub.paper");
      expect(box.themeLight).toBe("dark");
      expect(entries[0]!.value).toBe("dark");
    });
  });

  it("annulla una preview quando il pannello viene chiuso", async () => {
    const entries = [choiceEntry("appearance.theme", "light", ["light", "dark"])];
    await openSettings(entries, [theme("org.fub.paper", ["dark"])]);

    const catalog = document.querySelector<HTMLElement>('[data-theme-catalog]')!;
    const dark = [...catalog.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
      (radio) => radio.dataset.themeId === "org.fub.paper",
    )!;
    dark.click();
    await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));

    document.querySelector<HTMLButtonElement>("#settings-close")!.click();
    await vi.waitFor(() => {
      expect(box.preview).toBeNull();
      expect(document.documentElement.dataset.theme).toBe("light");
    });
    expect(entries[0]!.value).toBe("light");
  });

  it("mantiene un solo radio tabbabile e seleziona circolarmente la luce", async () => {
    await openSettings([
      choiceEntry("appearance.theme", "light", ["light", "dark"]),
      choiceEntry("appearance.contrast", "normal", ["normal", "high"]),
    ]);

    const groups = [...document.querySelectorAll<HTMLElement>('[role="radiogroup"]')];
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
      expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1]);
      radios[0]!.focus();
      const left = new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true });
      radios[0]!.dispatchEvent(left);
      expect(left.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(radios[1]);
      expect(radios.map((radio) => radio.tabIndex)).toEqual([-1, 0]);
      expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["false", "true"]);
      radios[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
      expect(document.activeElement).toBe(radios[0]);
      expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1]);
      expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["true", "false"]);
      radios[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
      expect(document.activeElement).toBe(radios[1]);
      expect(radios.map((radio) => radio.tabIndex)).toEqual([-1, 0]);
      expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["false", "true"]);
    }

    await vi.waitFor(() => {
      const currentGroups = [...document.querySelectorAll<HTMLElement>('[role="radiogroup"]')];
      expect(currentGroups).toHaveLength(2);
      for (const group of currentGroups) {
        const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
        expect(radios.filter((radio) => radio.tabIndex === 0)).toHaveLength(1);
        expect(radios.filter((radio) => radio.getAttribute("aria-checked") === "true")).toHaveLength(1);
      }
    });
  });
});

describe("la riga di un componente da aprire", () => {
  function mountPanel(): void {
    document.body.innerHTML = `
      <button id="open-settings"></button>
      <section id="settings-panel" hidden>
        <div id="settings-tabs" role="tablist">
          <button data-tab="settings"></button>
          <button data-tab="components"></button>
        </div>
        <button id="settings-close"></button>
        <div id="settings-body"></div>
      </section>`;
    mountSettings({ openVault: async () => "opened", reloadProvider: box.reloadProvider });
  }
  const panel = () => document.querySelector<HTMLElement>("#settings-panel")!;
  const tabOf = (name: string) =>
    document.querySelector<HTMLElement>(
      `button[data-settings-page="${name === "components" ? "componenti" : name === "settings" ? "temi" : name}"]`,
    )!;
  const searchSwitch = () => document.querySelector<HTMLInputElement>('[data-focus-key="switch:fub.search"]');

  it("a pannello chiuso apre la scheda «Componenti» con la riga a fuoco e segnata", async () => {
    mountPanel();
    expect(showComponent("fub.search")).toBe(true);
    await vi.waitFor(() => expect(document.activeElement).toBe(searchSwitch()));
    expect(panel().hidden).toBe(false);
    expect(tabOf("components").getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector('[data-component="fub.search"]')!.classList).toContain("components-row--found");
    // Il primo gesto dell'utente toglie il segno, e il fuoco resta.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    expect(document.querySelector(".components-row--found")).toBeNull();
    expect(document.activeElement).toBe(searchSwitch());
  });

  it("a pannello aperto su un'altra scheda cambia scheda e annulla l'anteprima del tema", async () => {
    const entries = [choiceEntry("appearance.theme", "light", ["light", "dark"])];
    box.entries = entries;
    box.themes = [theme("org.fub.paper", ["dark"])];
    document.documentElement.dataset.theme = box.themeLight;
    box.host = createFakeHost({ settings: entries });
    mountPanel();
    document.querySelector<HTMLButtonElement>("#open-settings")!.click();
    await vi.waitFor(() => expect(document.querySelector('[data-theme-catalog]')).not.toBeNull());
    const catalog = document.querySelector<HTMLElement>('[data-theme-catalog]')!;
    [...catalog.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
      .find((radio) => radio.dataset.themeId === "org.fub.paper")!
      .click();
    await vi.waitFor(() => expect(box.preview).not.toBeNull());

    expect(showComponent("fub.search")).toBe(true);
    await vi.waitFor(() => expect(document.activeElement).toBe(searchSwitch()));
    expect(box.preview).toBeNull();
    expect(tabOf("components").getAttribute("aria-selected")).toBe("true");
  });

  it("un componente che la mappa non ha apre la scheda e basta", async () => {
    mountPanel();
    expect(showComponent("fub.nessuno")).toBe(true);
    await vi.waitFor(() => expect(document.querySelector('[data-component="fub.search"]')).not.toBeNull());
    expect(tabOf("components").getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector(".components-row--found")).toBeNull();
  });

  it("il pannello chiuso prima che la riga arrivi non si riapre", async () => {
    mountPanel();
    expect(showComponent("fub.search")).toBe(true);
    document.querySelector<HTMLButtonElement>("#settings-close")!.click();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(panel().hidden).toBe(true);
    expect(document.querySelector(".components-row--found")).toBeNull();
  });

  it("smontato il pannello, la porta non apre più niente", () => {
    mountPanel();
    const stop = mountSettings({ openVault: async () => "opened", reloadProvider: box.reloadProvider });
    stop();
    expect(showComponent("fub.search")).toBe(false);
  });
});
