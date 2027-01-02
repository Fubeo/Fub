// @vitest-environment happy-dom
// La regola che regge i due temi: **quale luce vale**, date la scelta e il
// sistema.
//
// È una funzione di due argomenti e tre righe, e provarla sembra eccessivo
// finché non si guarda cosa succede quando sbaglia: l'app si apre nella luce
// che l'utente non ha chiesto, e non c'è niente che diventi rosso — il tema
// «funziona», è solo l'altro. È la stessa ragione per cui questa risoluzione
// sta in TypeScript e non in una `@media (prefers-color-scheme)` (il commento
// lungo sta in `theme.ts`): una media query si prova solo aprendo l'app in due
// sistemi diversi.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KernelNotice, SettingEntry, SettingSource, ThemeInfo, ThemePayload } from "../host/contract";
import { createFakeHost, type FakeHost, type ThemeFolderFake } from "../host/fake";
import { startKernelRouter } from "../state/kernel";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { mountedCss } from "./loader";

const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  notify: vi.fn(),
  trouble: vi.fn(),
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
        return method(...args);
      },
    },
  ),
  onKernelEvent: (handler: (notice: KernelNotice) => void) => {
    if (!box.host) throw new Error("host finto non montato");
    return box.host.module.onKernelEvent(handler);
  },
}));
vi.mock("../ui/notify", () => ({ notify: box.notify, reportThemeTrouble: box.trouble }));

import {
  currentTheme,
  currentThemeId,
  DENSITY_KEY,
  effectiveTheme,
  mountTheme,
  selectTheme,
  SERIES_THEME_ID,
  THEME_ID_KEY,
  THEME_KEY,
  whenThemeSettled,
  type Theme,
} from "./theme";

describe("quale luce vale", () => {
  it("una scelta esplicita vince sul sistema, in entrambi i versi", () => {
    // Il caso per cui la chiave esiste: chi vuole il chiaro su un sistema
    // scuro, e chi vuole lo scuro su un sistema chiaro. Se «vince» valesse solo
    // in una direzione, metà degli utenti non se ne accorgerebbe.
    expect(effectiveTheme("light", true)).toBe("light");
    expect(effectiveTheme("dark", false)).toBe("dark");
    expect(effectiveTheme("light", false)).toBe("light");
    expect(effectiveTheme("dark", true)).toBe("dark");
  });

  it("la stringa vuota è «come il sistema», che è il default dello schema", () => {
    expect(effectiveTheme("", true)).toBe("dark");
    expect(effectiveTheme("", false)).toBe("light");
  });

  it("qualunque altra cosa è «come il sistema», e non un terzo stato", () => {
    // Il valore arriva da un `settings.json` che si può scrivere a mano, e da
    // uno schema che un domani potrebbe avere un'opzione in più con una shell
    // vecchia davanti. Nessuno dei due deve poter spegnere il tema: un'app che
    // si apre senza colori perché una stringa non è stata riconosciuta è un
    // file di configurazione con il potere di renderla illeggibile, e la 0036
    // ha già deciso che non ce l'ha.
    // `lime` è inclusa: è stata un fascio, ma `temaEffettivo` non l'ha mai
    // saputo — e anche ora che il fascio non c'è più, il valore ignoto cade
    // nel «come il sistema». La migrazione avviene prima, in `mountTheme`.
    for (const strange of ["Dark", "auto", "sepia", "lime", "", null, undefined, 3, {}, []]) {
      expect(effectiveTheme(strange, true)).toBe("dark");
      expect(effectiveTheme(strange, false)).toBe("light");
    }
  });
});

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
let activeLifetime: Lifetime | null = null;

function restoreMatchMedia(): void {
  if (originalMatchMedia) {
    Object.defineProperty(window, "matchMedia", originalMatchMedia);
  } else {
    delete (window as { matchMedia?: unknown }).matchMedia;
  }
}

function installMatchMedia(initialDark: boolean | null): { setDark(next: boolean): void } {
  if (initialDark === null) {
    Object.defineProperty(window, "matchMedia", { value: undefined, configurable: true, writable: true });
    return { setDark() {} };
  }
  let dark = initialDark;
  const darkList = new EventTarget();
  Object.defineProperties(darkList, {
    media: { value: "(prefers-color-scheme: dark)", configurable: true },
    matches: { get: () => dark, configurable: true },
  });
  const matchMedia = (query: string): MediaQueryList => {
    if (query === "(prefers-color-scheme: dark)") return darkList as unknown as MediaQueryList;
    return Object.assign(new EventTarget(), { media: query, matches: false }) as unknown as MediaQueryList;
  };
  Object.defineProperty(window, "matchMedia", { value: matchMedia, configurable: true, writable: true });
  return {
    setDark(next: boolean) {
      dark = next;
      darkList.dispatchEvent(new Event("change"));
    },
  };
}

function setting(key: string, value: string, source: SettingSource = "machine", fallback = ""): SettingEntry {
  return {
    spec: {
      key,
      label: key,
      description: "",
      group: "Aspetto",
      scope: "machine",
      kind: { kind: "text", default: fallback },
      program_writable: false,
    },
    value,
    source,
  };
}

function installedTheme(id: string, lights: readonly Theme[]): ThemeFolderFake {
  const manifest: ThemeInfo["manifest"] = {
    id,
    name: id,
    version: "1.0.0",
    engine: "theme-2",
    lights: [...lights],
    asset_namespace: `theme://${id}/`,
    motion: ["opacity", "transform"],
    extends: SERIES_THEME_ID,
  };
  const skin = `.shell-tooltip { white-space: nowrap; }\n/* ${id} */\n`;
  const payloads: Record<string, ThemePayload> = {};
  for (const light of lights) {
    payloads[`${id}:${light}`] = { manifest, light, sheet: null, skin, assets: {} };
  }
  return { info: { manifest, trust: "community" }, payloads };
}

async function start(options: {
  themes: ThemeFolderFake[];
  settings: SettingEntry[];
  systemDark: boolean | null;
}): Promise<{ host: FakeHost; setDark: (next: boolean) => void }> {
  const themePayloads: Record<string, ThemePayload> = {};
  for (const item of options.themes) Object.assign(themePayloads, item.payloads);
  const host = createFakeHost({
    themes: options.themes.map((item) => item.info),
    themePayloads,
    settings: options.settings,
  });
  box.host = host;
  const media = installMatchMedia(options.systemDark);
  const lifetime = openLifetime();
  activeLifetime = lifetime;
  lifetime.add(await startKernelRouter());
  mountTheme(lifetime, () => {});
  await whenThemeSettled();
  return { host, setDark: media.setDark };
}

describe("tema installato con la scelta «come il sistema»", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    box.host = null;
    document.head.innerHTML = "";
    document.adoptedStyleSheets = [];
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.contrast;
    localStorage.clear();
  });

  afterEach(() => {
    activeLifetime?.close();
    activeLifetime = null;
    restoreMatchMedia();
  });

  it.each([true, false])("con entrambe le luci resta dopo un reread (sistema scuro: %s)", async (systemDark) => {
    const id = "acme.carta";
    const { host } = await start({
      themes: [installedTheme(id, ["light", "dark"])],
      settings: [
        setting(THEME_KEY, "", "default"),
        setting(THEME_ID_KEY, SERIES_THEME_ID, "default", SERIES_THEME_ID),
        setting(DENSITY_KEY, "comfortable", "default", "comfortable"),
      ],
      systemDark,
    });

    await selectTheme(id, "");
    expect(currentThemeId()).toBe(id);

    await host.module.api.setSetting(DENSITY_KEY, "compact");
    await vi.waitFor(() => expect(mountedCss("preferenze")).toContain("--row-h: 24px"));

    expect(currentThemeId()).toBe(id);
    expect(currentTheme()).toBe(systemDark ? "dark" : "light");
    expect(mountedCss("pelle-tema")).toContain(id);
  });

  it("al riavvio con scelta «come il sistema» e id salvato rimonta il tema installato", async () => {
    const id = "acme.carta";
    await start({
      themes: [installedTheme(id, ["light", "dark"])],
      settings: [
        setting(THEME_KEY, "", "default"),
        setting(THEME_ID_KEY, id, "machine", SERIES_THEME_ID),
      ],
      systemDark: true,
    });

    expect(currentThemeId()).toBe(id);
    expect(currentTheme()).toBe("dark");
    expect(mountedCss("pelle-tema")).toContain(id);
  });

  it("un tema con sola luce scura segue il sistema e torna da solo senza riscrivere l'id", async () => {
    const id = "acme.notte";
    const { host, setDark } = await start({
      themes: [installedTheme(id, ["dark"])],
      settings: [
        setting(THEME_KEY, "", "default"),
        setting(THEME_ID_KEY, id, "machine", SERIES_THEME_ID),
      ],
      systemDark: true,
    });

    expect(currentThemeId()).toBe(id);
    expect(currentTheme()).toBe("dark");
    expect(mountedCss("pelle-tema")).toContain(id);

    setDark(false);
    await vi.waitFor(() => expect(currentTheme()).toBe("light"));
    expect(currentThemeId()).toBe(SERIES_THEME_ID);
    expect(mountedCss("pelle-tema")).toBeNull();
    expect(box.trouble).not.toHaveBeenCalled();

    setDark(true);
    await vi.waitFor(() => expect(currentTheme()).toBe("dark"));
    expect(currentThemeId()).toBe(id);
    expect(mountedCss("pelle-tema")).toContain(id);
    expect(host.atGate("setSetting")).toEqual([]);
  });

  it("un tema con sola luce scura e scelta esplicita chiara ricade su quello di serie", async () => {
    const id = "acme.notte";
    await start({
      themes: [installedTheme(id, ["dark"])],
      settings: [
        setting(THEME_KEY, "light", "machine"),
        setting(THEME_ID_KEY, id, "machine", SERIES_THEME_ID),
      ],
      systemDark: true,
    });

    expect(currentThemeId()).toBe(SERIES_THEME_ID);
    expect(currentTheme()).toBe("light");
    expect(mountedCss("pelle-tema")).toBeNull();
  });

  it("senza matchMedia selectTheme, reread e apply usano lo stesso ripiego scuro", async () => {
    const id = "acme.notte";
    const { host } = await start({
      themes: [installedTheme(id, ["dark"])],
      settings: [
        setting(THEME_KEY, "", "default"),
        setting(THEME_ID_KEY, SERIES_THEME_ID, "default", SERIES_THEME_ID),
        setting(DENSITY_KEY, "comfortable", "default", "comfortable"),
      ],
      systemDark: null,
    });

    await selectTheme(id, "");
    await host.module.api.setSetting(DENSITY_KEY, "compact");
    await vi.waitFor(() => expect(mountedCss("preferenze")).toContain("--row-h: 24px"));

    expect(currentThemeId()).toBe(id);
    expect(currentTheme()).toBe("dark");
    expect(mountedCss("pelle-tema")).toContain(id);
  });
});
