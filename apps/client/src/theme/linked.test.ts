// @vitest-environment happy-dom
//
// Il tema collegato (PA T37): l'autore collega la cartella del suo tema in
// modalità sviluppatore, e a ogni salvataggio l'host suona
// `fub://theme-changed`. `theme/theme.ts` rilegge il tema in sviluppo, lo
// passa dal cancello della shell e, solo se regge, lo rimonta. Qui si prova
// ciò che la persona vede: un salvataggio rotto lascia montato l'ultimo buono
// e la diagnosi lo dice; la cartella sparita torna alla serie con un avviso;
// cinquanta salvataggi di fila non fanno cinquanta rimontaggi in volo; il
// campanello si stacca quando il montaggio del tema finisce.
//
// Il catalogo e il cancello sono quelli veri; l'host è il finto, con la
// cartella collegata che si può cambiare fra un campanello e l'altro.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry, ThemeInfo, ThemePayload } from "../host/contract";
import type { FakeHost, ThemeFolderFake } from "../host/fake";

const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  notify: vi.fn(),
  trouble: vi.fn(),
  /// La prossima chiamata a questa porta aspetta `until` prima di rispondere
  /// (con la risposta di quando è partita): una lettura lenta.
  slowNext: null as { name: string; until: Promise<void> } | null,
  /// Chi ascolta `setting_changed`: qui lo suona la prova.
  settingChanged: null as ((event: { key: string }) => void) | null,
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
        const slow = box.slowNext;
        if (slow !== null && slow.name === name) {
          box.slowNext = null;
          return slow.until.then(() => result);
        }
        return result;
      },
    },
  ),
}));
vi.mock("../state/kernel", () => ({
  onEvent: (type: string, handler: (event: { key: string }) => void) => {
    if (type === "setting_changed") box.settingChanged = handler;
    return () => {};
  },
}));
vi.mock("../ui/notify", () => ({ notify: box.notify, reportThemeTrouble: box.trouble }));

const { createFakeHost, developerModeSetting, extendingTheme } = await import("../host/fake");
const {
  currentThemeId,
  DENSITY_KEY,
  DEVELOPER_THEME_FOLDER_KEY,
  linkedTheme,
  mountTheme,
  reloadThemeCatalog,
  themeCatalog,
  themeFolderChanged,
  themeLinkChanged,
  whenThemeSettled,
} = await import("./theme");
const { openLifetime } = await import("../ui/lifetime");
const { mountedCss } = await import("./loader");
const { linkedDiagnosis } = await import("../panels/theme-folder");

const FOLDER = "/temi/carta";
const ID = "acme.carta";

/// Il tema della cartella, con un segno nella pelle per riconoscere quale
/// versione è montata.
function carta(mark: string, skin = `.shell-tooltip { white-space: nowrap; }\n/* ${mark} */\n`): ThemeFolderFake {
  const manifest: ThemeInfo["manifest"] = { ...extendingTheme(ID).info.manifest, name: "Carta", version: "0.1.0" };
  const payload = (light: "light" | "dark"): ThemePayload => ({ manifest, light, sheet: null, skin, assets: {} });
  return {
    info: { manifest, trust: "community" },
    payloads: { [`${ID}:light`]: payload("light"), [`${ID}:dark`]: payload("dark") },
  };
}

/// Un salvataggio a metà: la pelle usa un hook che l'anatomia non dichiara.
function broken(): ThemeFolderFake {
  return carta("rotto", ".rotto-titolo { color: red; }\n/* rotto */\n");
}

function entry(key: string, value: string): SettingEntry {
  return {
    spec: {
      key,
      label: key,
      description: "",
      group: "Aspetto",
      scope: "machine",
      kind: { kind: "text", default: "" },
      program_writable: false,
    },
    value,
    source: "machine",
  };
}

type Folders = Record<string, ThemeFolderFake>;

function start(folders: Folders, linked: string | null = FOLDER) {
  box.host = createFakeHost({
    settings: [developerModeSetting(true), entry("appearance.theme", "light"), entry("appearance.theme-id", ID)],
    themeFolders: folders,
    linkedThemeFolder: linked,
  });
  const lifetime = openLifetime();
  mountTheme(lifetime, () => {});
  return lifetime;
}

// Gli strati del tema sono fogli costruiti (`loader.ts`, per la CSP).
const skin = () => mountedCss("pelle-tema") ?? "";
const settle = () => vi.waitFor(() => expect(linkedTheme()?.goodAt ?? null).not.toBeNull());

beforeEach(() => {
  vi.clearAllMocks();
  box.slowNext = null;
  document.head.innerHTML = "";
  document.adoptedStyleSheets = [];
  document.documentElement.dataset.theme = "light";
  localStorage.clear();
});

describe("il tema collegato si rimonta a ogni salvataggio", () => {
  it("un salvataggio buono rimonta il tema e la riga dice dopo quale file", async () => {
    const folders: Folders = { [FOLDER]: carta("v1") };
    const lifetime = start(folders);
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();
    expect(currentThemeId()).toBe(ID);

    folders[FOLDER] = carta("v2");
    expect(box.host!.themeFolderChanged(["skin.css"])).toBe(true);

    await vi.waitFor(() => expect(skin()).toContain("v2"));
    expect(linkedTheme()!.reloaded?.changed).toEqual(["skin.css"]);
    expect(linkedTheme()!.attemptAt).toBeNull();
    expect(linkedDiagnosis(linkedTheme())).toBeNull();
    lifetime.close();
  });

  it("un fascio rifiutato a metà salvataggio lascia montato l'ultimo buono, e la diagnosi lo dice", async () => {
    const folders: Folders = { [FOLDER]: carta("v1") };
    const lifetime = start(folders);
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();
    const goodAt = linkedTheme()!.goodAt!;

    folders[FOLDER] = broken();
    box.host!.themeFolderChanged(["skin.css"]);

    await vi.waitFor(() => expect(linkedTheme()!.rejection).not.toBeNull());
    // Il tema in uso non cambia: la pelle è ancora quella di prima.
    expect(skin()).toContain("v1");
    expect(skin()).not.toContain("rotto");
    expect(currentThemeId()).toBe(ID);
    expect(box.notify).toHaveBeenCalledWith(expect.stringContaining("Carta"), "guasto");

    const diagnosis = linkedDiagnosis(linkedTheme())!;
    expect(diagnosis.name).toBe("Carta");
    expect(diagnosis.lastGood).toBe(goodAt);
    expect(diagnosis.mounted).toBe(true);
    expect(diagnosis.text.some((reason) => reason.includes(".rotto-titolo"))).toBe(true);

    // Il salvataggio dopo, sistemato, rimonta e la diagnosi sparisce.
    folders[FOLDER] = carta("v3");
    box.host!.themeFolderChanged(["skin.css"]);
    await vi.waitFor(() => expect(skin()).toContain("v3"));
    expect(linkedDiagnosis(linkedTheme())).toBeNull();
    lifetime.close();
  });

  it("la cartella sparita torna alla serie e lo dice una volta", async () => {
    const folders: Folders = { [FOLDER]: carta("v1") };
    const lifetime = start(folders);
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();

    delete folders[FOLDER];
    box.host!.themeFolderChanged([]);

    await vi.waitFor(() => expect(skin()).not.toContain("v1"));
    expect(linkedTheme()!.link.state).toBe("missing");
    const missing = box.notify.mock.calls.filter(([, kind]) => kind === "guasto");
    expect(missing).toHaveLength(1);
    expect(String(missing[0]![0])).toContain("non c'è più");
    lifetime.close();
  });

  it("all'avvio una cartella collegata che non c'è più si dice, e l'avvio non si ferma", async () => {
    const lifetime = start({});
    await vi.waitFor(() =>
      expect(box.notify).toHaveBeenCalledWith(expect.stringContaining(FOLDER), "guasto"),
    );
    expect(mountedCss("foglio")).not.toBeNull();
    lifetime.close();
  });

  it("cinquanta salvataggi di fila: al più un rimontaggio in volo, e l'ultimo vince", async () => {
    const folders: Folders = { [FOLDER]: carta("v1") };
    const lifetime = start(folders);
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();
    const reads = () => box.host!.calls.filter((call) => call.gate === "listThemes").length;
    const before = reads();

    for (let save = 0; save < 50; save += 1) {
      folders[FOLDER] = carta(`s${save}`);
      box.host!.themeFolderChanged(["skin.css"]);
    }

    await vi.waitFor(() => expect(skin()).toContain("s49"));
    // Il primo in volo, e al più uno che aspetta: l'ultimo.
    expect(reads() - before).toBeLessThanOrEqual(2);
    lifetime.close();
  });

  it("chiuso il montaggio del tema, il campanello non c'è più", async () => {
    const folders: Folders = { [FOLDER]: carta("v1") };
    const first = start(folders);
    await vi.waitFor(() => expect(box.host!.calls.some((call) => call.gate === "onThemeChanged")).toBe(true));
    await settle();
    first.close();
    expect(box.host!.themeFolderChanged(["skin.css"])).toBe(false);

    // Un secondo montaggio ha il suo campanello, uno solo.
    const second = openLifetime();
    mountTheme(second, () => {});
    await vi.waitFor(() => expect(box.host!.themeFolderChanged([])).toBe(true));
    second.close();
    expect(box.host!.themeFolderChanged([])).toBe(false);
  });

  it("una lettura del catalogo partita prima del salvataggio non rimette il fascio vecchio", async () => {
    const folders: Folders = { [FOLDER]: carta("v1") };
    const lifetime = start(folders);
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();

    // Una rilettura del catalogo parte e la sua prima lettura del fascio (v1)
    // resta in volo.
    let release!: () => void;
    box.slowNext = { name: "readTheme", until: new Promise<void>((resolve) => (release = resolve)) };
    const reading = reloadThemeCatalog();
    await vi.waitFor(() => expect(box.slowNext).toBeNull());

    folders[FOLDER] = carta("v2");
    box.host!.themeFolderChanged(["skin.css"]);
    await vi.waitFor(() => expect(skin()).toContain("v2"));

    // La lettura vecchia arriva dopo il rimontaggio: non scrive più niente.
    release();
    await reading;
    await vi.waitFor(() => expect(linkedTheme()!.reloaded).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(skin()).toContain("v2");
    expect(skin()).not.toContain("v1");
    lifetime.close();
  });

  it("un salvataggio che le porte dell'host rifiutano lascia l'ultimo buono anche dopo una rilettura", async () => {
    const folders: Record<string, ThemeFolderFake | { reason: "malformed"; detail: string }> = {
      [FOLDER]: carta("v1"),
    };
    const lifetime = start(folders as Folders);
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();

    folders[FOLDER] = { reason: "malformed", detail: "expected value at line 1 column 3" };
    box.host!.themeFolderChanged(["manifest.json"]);
    await vi.waitFor(() => expect(linkedTheme()!.link.state).toBe("refused"));

    // L'host non elenca più il tema; il catalogo riletto lo tiene col fascio
    // buono, e il tema in uso non torna alla serie.
    await reloadThemeCatalog();
    expect((await themeCatalog()).map((theme) => theme.manifest.id)).toContain(ID);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(currentThemeId()).toBe(ID);
    expect(skin()).toContain("v1");
    lifetime.close();
  });

  it("un campanello arrivato dopo uno scollegamento non rimonta niente", async () => {
    const folders: Folders = { [FOLDER]: carta("v1") };
    const lifetime = start(folders);
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();
    const stale = { ...(await box.host!.module.api.themeLink())!, changed: ["skin.css"] };
    await box.host!.module.api.unlinkThemeFolder();
    await themeLinkChanged(null);
    folders[FOLDER] = carta("vecchio");
    await themeFolderChanged(stale);
    expect(skin()).not.toContain("vecchio");
    expect(linkedTheme()).toBeNull();
    lifetime.close();
  });

  it("scollegata da un'altra finestra, una cartella rifiutata non resta in elenco", async () => {
    const folders: Record<string, ThemeFolderFake | { reason: "malformed"; detail: string }> = {
      [FOLDER]: carta("v1"),
    };
    const lifetime = start(folders as Folders);
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();
    folders[FOLDER] = { reason: "malformed", detail: "expected value at line 1 column 3" };
    box.host!.themeFolderChanged(["manifest.json"]);
    await vi.waitFor(() => expect(linkedTheme()!.link.state).toBe("refused"));

    // Qui arriva solo l'impostazione cambiata.
    await box.host!.module.api.unlinkThemeFolder();
    box.settingChanged!({ key: DEVELOPER_THEME_FOLDER_KEY });

    await vi.waitFor(() => expect(linkedTheme()).toBeNull());
    await vi.waitFor(() => expect(skin()).not.toContain("v1"));
    expect((await themeCatalog()).map((theme) => theme.manifest.id)).not.toContain(ID);
    lifetime.close();
  });

  it("la stessa impostazione con la stessa cartella non ne perde la storia", async () => {
    const lifetime = start({ [FOLDER]: carta("v1") });
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();
    const { since, goodAt } = linkedTheme()!;
    const reads = () => box.host!.calls.filter((call) => call.gate === "listThemes").length;
    const before = reads();
    box.settingChanged!({ key: DEVELOPER_THEME_FOLDER_KEY });
    await vi.waitFor(() => expect(reads()).toBeGreaterThan(before));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(linkedTheme()).toMatchObject({ since, goodAt });
    lifetime.close();
  });

  it("due collegamenti vicini: vale la cartella del secondo", async () => {
    const lifetime = start({ [FOLDER]: carta("v1") });
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();
    const link = (await box.host!.module.api.themeLink())!;
    // Il secondo aspetta ancora le impostazioni quando il primo finisce.
    const first = themeLinkChanged({ ...link, folder: "/temi/prima" });
    let release!: () => void;
    box.slowNext = { name: "queryIndex", until: new Promise<void>((resolve) => (release = resolve)) };
    const second = themeLinkChanged({ ...link, folder: "/temi/seconda" });
    expect(box.slowNext).toBeNull();
    await first;
    release();
    await second;
    expect(linkedTheme()!.link.folder).toBe("/temi/seconda");
    lifetime.close();
  });

  it("chiuso il montaggio con una lettura in volo, il tema non si rimonta", async () => {
    let release!: () => void;
    box.slowNext = { name: "readTheme", until: new Promise<void>((resolve) => (release = resolve)) };
    const lifetime = start({ [FOLDER]: carta("v1") });
    await vi.waitFor(() => expect(box.slowNext).toBeNull());
    lifetime.close();
    // Chi aspettava la prima lettura non resta appeso.
    await whenThemeSettled();
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(skin()).not.toContain("v1");
  });

  it("chiuso il montaggio, una rilettura rimandata non parte più", async () => {
    const lifetime = start({ [FOLDER]: carta("v1") });
    await vi.waitFor(() => expect(skin()).toContain("v1"));
    await settle();
    let release!: () => void;
    box.slowNext = { name: "queryIndex", until: new Promise<void>((resolve) => (release = resolve)) };
    box.settingChanged!({ key: DENSITY_KEY });
    await vi.waitFor(() => expect(box.slowNext).toBeNull());
    box.settingChanged!({ key: DENSITY_KEY });
    lifetime.close();
    // Una lettura in più consumerebbe questa.
    const unread = { name: "queryIndex", until: Promise.resolve() };
    box.slowNext = unread;
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(box.slowNext).toBe(unread);
  });

  it("un elenco dei temi che non si legge non butta via le impostazioni lette", async () => {
    box.host = createFakeHost({
      settings: [
        developerModeSetting(true),
        entry("appearance.theme", "light"),
        entry("appearance.theme-id", ID),
        entry(DENSITY_KEY, "compact"),
      ],
      themeFolders: { [FOLDER]: carta("v1") },
      linkedThemeFolder: FOLDER,
    });
    const repair = box.host.fault("listThemes", "disco occupato");
    const lifetime = openLifetime();
    mountTheme(lifetime, () => {});
    await whenThemeSettled();
    expect(mountedCss("preferenze")).toContain("--row-h: 24px");
    // La scelta resta scritta anche mentre il tema non si può montare.
    expect(currentThemeId()).toBe(ID);

    // Riletto l'elenco, il tema scelto torna da sé.
    repair();
    await reloadThemeCatalog();
    expect(currentThemeId()).toBe(ID);
    expect(skin()).toContain("v1");
    lifetime.close();
  });
});
