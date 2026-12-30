// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../host/contract";

const fake = vi.hoisted(() => ({
  entries: [] as Array<{
    spec: {
      key: string;
      label: string;
      description: string;
      group: string;
      scope: "vault";
      kind: { kind: "list"; default: string[] };
      program_writable: boolean;
    };
    value: string[];
    source: "default" | "vault";
  }>,
  setSetting: vi.fn(),
  resetSetting: vi.fn(),
}));

vi.mock("../host/ipc", () => ({
  api: {
    setSetting: fake.setSetting,
    resetSetting: fake.resetSetting,
  },
}));

vi.mock("../host/query", () => ({ settings: async () => fake.entries }));
vi.mock("../state/kernel", () => ({ onEvent: vi.fn() }));
vi.mock("../ui/commands", () => ({ allCommands: () => [], shortcutCommands: () => [], commandOfKeybindingKey: () => null, keybindingKey: (id: string) => id, newKinds: () => ["note"], newKindLabel: () => "Nota", registerComponentRow: () => () => {}, registerSettingRow: () => () => {} }));
vi.mock("../ui/permissions", () => ({
  TRUST_LABELS: {},
  isPermissionKey: () => false,
  rows: () => [],
}));
vi.mock("../ui/a11y", () => ({ trapFocus: () => () => {} }));
vi.mock("../ui/motion", () => ({
  enterSurface: () => {},
  exitSurface: (_el: HTMLElement, done: () => void) => done(),
}));
vi.mock("../ui/tooltip", () => ({ setTooltip: () => {} }));
vi.mock("../ui/notify", () => ({ notify: vi.fn() }));

import { onEvent } from "../state/kernel";
import { mountSettings } from "./settings";
import { pageIdForEntry } from "./settings-nav";

const EXCLUDED = "files.excluded-folders";

function listEntry(
  key: string,
  value: string[],
  source: "default" | "vault" = "default",
  defaults: string[] = ["node_modules"],
): SettingEntry {
  return {
    spec: {
      key,
      label: key,
      description: "",
      group: "File",
      scope: "vault",
      kind: { kind: "list", default: defaults },
      program_writable: false,
    },
    value,
    source,
  };
}

async function openPanel(entries: SettingEntry[]): Promise<void> {
  document.querySelector<HTMLButtonElement>("#settings-close")?.click();
  fake.entries = entries as typeof fake.entries;
  document.body.innerHTML = `
    <button id="open-settings"></button>
    <section id="settings-panel" hidden>
      <div id="settings-tabs"><button data-tab="settings"></button></div>
      <button id="settings-close"></button>
      <div id="settings-body"></div>
    </section>`;
  mountSettings({
    openVault: async () => "opened",
    reloadProvider: async () => {},
  });
  document.querySelector<HTMLButtonElement>("#open-settings")!.click();
  if (entries[0]) {
    const targetPage = pageIdForEntry(entries[0]);
    await vi.waitFor(() => expect(document.querySelector(`button[data-settings-page="${targetPage}"]`)).not.toBeNull());
    document.querySelector<HTMLButtonElement>(`button[data-settings-page="${targetPage}"]`)!.click();
  }
  await vi.waitFor(() => {
    expect(document.querySelector("#settings-body .setting-row")).not.toBeNull();
  });
}

function submitFolder(value: string): void {
  const input = document.getElementById(`setting-${EXCLUDED}`) as HTMLInputElement;
  input.value = value;
  input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

beforeEach(() => {
  vi.clearAllMocks();
  fake.setSetting.mockImplementation(async (key: string, value: string[]) => {
    const entry = fake.entries.find((candidate) => candidate.spec.key === key)!;
    entry.value = value;
    entry.source = "vault";
  });
  fake.resetSetting.mockImplementation(async (key: string) => {
    const entry = fake.entries.find((candidate) => candidate.spec.key === key)!;
    entry.value = [...entry.spec.kind.default];
    entry.source = "default";
  });
});

describe("le cartelle escluse nel pannello", () => {
  it("normalizza l'aggiunta e rimuove inviando ogni volta la lista intera", async () => {
    await openPanel([listEntry(EXCLUDED, ["node_modules"])]);

    submitFolder("  /Build/  ");
    await vi.waitFor(() => {
      expect(fake.setSetting).toHaveBeenCalledWith(EXCLUDED, ["node_modules", "Build"]);
    });

    await vi.waitFor(() => {
      expect(document.querySelector<HTMLButtonElement>('[aria-label="Rimuovi Build dalle cartelle escluse"]')).not.toBeNull();
    });
    document
      .querySelector<HTMLButtonElement>('[aria-label="Rimuovi Build dalle cartelle escluse"]')!
      .click();
    await vi.waitFor(() => {
      expect(fake.setSetting).toHaveBeenLastCalledWith(EXCLUDED, ["node_modules"]);
    });
  });

  it("rimuovere l'ultima voce scrive la lista vuota, senza trasformarla in reset", async () => {
    await openPanel([listEntry(EXCLUDED, ["target"], "vault")]);

    document
      .querySelector<HTMLButtonElement>('[aria-label="Rimuovi target dalle cartelle escluse"]')!
      .click();

    await vi.waitFor(() => {
      expect(fake.setSetting).toHaveBeenCalledWith(EXCLUDED, []);
    });
    expect(fake.resetSetting).not.toHaveBeenCalled();
  });

  it("Azzera usa la porta di reset e ripristina il default", async () => {
    const entry = listEntry(EXCLUDED, ["target"], "vault", ["node_modules"]);
    await openPanel([entry]);

    const reset = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Azzera",
    )!;
    reset.click();

    await vi.waitFor(() => {
      expect(fake.resetSetting).toHaveBeenCalledWith(EXCLUDED);
      expect(entry.value).toEqual(["node_modules"]);
      expect(entry.source).toBe("default");
    });
  });

  it.each([
    ["   ", "Scrivi il nome di una cartella."],
    ["NODE_MODULES", "NODE_MODULES è già nell’elenco."],
    ["/.FUB/", ".FUB è una cartella strutturale e resta sempre esclusa."],
    ["progetti/privati", "Scrivi un nome di cartella, non un percorso."],
  ])("rifiuta %j con un errore accessibile", async (value, message) => {
    await openPanel([listEntry(EXCLUDED, ["node_modules"])]);

    submitFolder(value);

    const input = document.getElementById(`setting-${EXCLUDED}`) as HTMLInputElement;
    const error = document.getElementById(`setting-${EXCLUDED}-error`) as HTMLElement;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toBe(message);
    expect(fake.setSetting).not.toHaveBeenCalled();
  });

  it("lascia le altre liste in sola lettura", async () => {
    await openPanel([
      listEntry(EXCLUDED, ["node_modules"]),
      listEntry("sync.exclude", ["drafts"]),
    ]);

    document.querySelector<HTMLButtonElement>('button[data-settings-page="copie"]')!.click();
    await vi.waitFor(() => expect(document.getElementById("setting-sync.exclude")).not.toBeNull());
    const readonly = document.getElementById("setting-sync.exclude");
    expect(readonly).not.toBeNull();
    expect(readonly).not.toBeInstanceOf(HTMLInputElement);
    expect(document.querySelectorAll("button[type=submit]")).toHaveLength(0);
  });
});

describe("l'esito vicino al campo", () => {
  it("su errore conserva il valore autorevole e mostra l'input provato vicino alla riga", async () => {
    await openPanel([listEntry(EXCLUDED, ["node_modules"])]);
    fake.setSetting.mockRejectedValueOnce(new Error("disco non scrivibile"));

    submitFolder("Build");

    await vi.waitFor(() => {
      expect(fake.setSetting).toHaveBeenCalledWith(EXCLUDED, ["node_modules", "Build"]);
    });
    await vi.waitFor(() => {
      const row = document.querySelector('[data-setting-key="files.excluded-folders"] .setting-error');
      expect(row).not.toBeNull();
      expect(row!.textContent).toContain("Impostazione non cambiata");
      expect(row!.textContent).toContain("Build");
      expect(row!.getAttribute("role")).toBe("alert");
    });
    // Il valore autorevole resta: la lista non mostra la voce non scritta.
    expect(document.querySelector("#settings-body")!.textContent).not.toContain("Rimuovi Build");
    // Lo scope resta visibile accanto all'esito.
    expect(document.querySelector("#settings-body")!.textContent).toContain("valore predefinito");
  });

  it("il giro di pending non blocca le altre righe", async () => {
    await openPanel([
      listEntry(EXCLUDED, ["node_modules"]),
      listEntry("files.other-folders", ["a"]),
    ]);
    let release!: () => void;
    fake.setSetting.mockImplementationOnce(
      () => new Promise<string[]>((resolve) => { release = () => resolve(["node_modules"]); }),
    );

    submitFolder("Build");
    await vi.waitFor(() => {
      expect(document.querySelector('[data-setting-key="files.excluded-folders"]')?.getAttribute("aria-busy")).toBe("true");
    });
    // La riga in volo è disabilitata, l'altra no: il blocco è minimo.
    const row = document.querySelector('[data-setting-key="files.excluded-folders"]')!;
    for (const control of row.querySelectorAll("input, select, button")) {
      expect((control as HTMLButtonElement).disabled).toBe(true);
    }
    const other = document.querySelector('[data-setting-key="files.other-folders"]')!;
    expect(other.getAttribute("aria-busy")).toBeNull();
    release();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-setting-key="files.excluded-folders"]')?.getAttribute("aria-busy")).toBeNull();
    });
  });
});

describe("gli strumenti della colonna nel pannello", () => {
  const TOOLBAR = "draw.toolbar";
  const toolbar = (value: string[], source: "default" | "vault" = "vault"): SettingEntry => ({
    spec: {
      key: TOOLBAR,
      label: "Strumenti della colonna",
      description: "",
      group: "Disegni",
      scope: "vault",
      kind: { kind: "list", default: [] },
      program_writable: false,
    },
    value,
    source,
  });
  const box = (tool: string): HTMLInputElement => document.getElementById(`setting-${TOOLBAR}-${tool}`) as HTMLInputElement;

  it("una casella per strumento; gli scelti si scrivono nel loro ordine, e un nome sconosciuto resta in fondo", async () => {
    await openPanel([toolbar(["highlighter", "select", "domani"])]);
    expect(box("highlighter").checked).toBe(true);
    expect(box("pen").checked).toBe(false);
    const input = box("pen");
    input.focus();
    input.click();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalled());
    expect(fake.setSetting).toHaveBeenLastCalledWith(TOOLBAR, ["highlighter", "select", "pen", "domani"]);
  });

  it("vuota, la colonna di serie: tutte le caselle accese", async () => {
    await openPanel([toolbar([], "default")]);
    const boxes = [...document.querySelectorAll<HTMLInputElement>(`[id^="setting-${TOOLBAR}-"][type="checkbox"]`)];
    expect(boxes.length).toBe(15);
    expect(boxes.filter((each) => !each.checked)).toEqual([]);
  });

  it("tolto uno strumento dalla colonna di serie restano gli altri, nel suo ordine", async () => {
    await openPanel([toolbar([])]);
    box("hand").click();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalled());
    expect(fake.setSetting).toHaveBeenLastCalledWith(TOOLBAR, ["select", "zoom", "eyedropper", "pen", "highlighter", "eraser", "rect", "roundedRect", "ellipse", "polygon", "star", "line", "arrow", "text"]);
  });

  it("uno strumento rimesso va in fondo", async () => {
    await openPanel([toolbar(["select", "zoom", "eyedropper", "pen", "highlighter", "eraser", "rect", "roundedRect", "ellipse", "polygon", "star", "line", "arrow", "text"])]);
    box("hand").click();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalled());
    expect(fake.setSetting).toHaveBeenLastCalledWith(TOOLBAR, [...["select", "zoom", "eyedropper", "pen", "highlighter", "eraser", "rect", "roundedRect", "ellipse", "polygon", "star", "line", "arrow", "text"], "hand"]);
  });

  it("la Selezione c'è sempre: la sua casella è accesa e ferma, e tolto l'ultimo strumento resta lei", async () => {
    await openPanel([toolbar(["pen"])]);
    expect(box("select").checked).toBe(true);
    expect(box("select").disabled).toBe(true);
    box("pen").click();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalled());
    expect(fake.setSetting).toHaveBeenLastCalledWith(TOOLBAR, ["select"]);
  });

  it("con soli nomi sconosciuti la colonna è quella di serie, e le caselle la mostrano", async () => {
    await openPanel([toolbar(["domani"])]);
    expect(box("pen").checked).toBe(true);
    expect(box("hand").checked).toBe(true);
  });

  it("il predefinito accanto a «Azzera» dice la colonna di serie", async () => {
    await openPanel([toolbar(["pen"])]);
    const row = document.querySelector<HTMLElement>(`[data-setting-key="${TOOLBAR}"]`)!;
    expect(row.querySelector(".setting-default")?.textContent).toBe("Predefinito: Quelli di serie");
  });
});

describe("gli strumenti della colonna della lavagna nel pannello", () => {
  const CANVAS_TOOLBAR = "canvas.toolbar";
  const ALL_TOOLS = ["select", "hand", "pen", "highlighter", "eraser", "text", "connect"];
  const toolbar = (value: string[]): SettingEntry => ({
    spec: {
      key: CANVAS_TOOLBAR,
      label: "Strumenti della colonna",
      description: "",
      group: "Lavagna",
      scope: "vault",
      kind: { kind: "list", default: [] },
      program_writable: false,
    },
    value,
    source: value.length === 0 ? "default" : "vault",
  });
  const box = (tool: string): HTMLInputElement => document.getElementById(`setting-${CANVAS_TOOLBAR}-${tool}`) as HTMLInputElement;

  it("una casella per strumento della lavagna; cambiata una, la lista si scrive nel suo ordine", async () => {
    await openPanel([toolbar(["pen", "select"])]);
    expect(box("pen").checked).toBe(true);
    expect(box("hand").checked).toBe(false);
    const input = box("hand");
    input.focus();
    input.click();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalled());
    expect(fake.setSetting).toHaveBeenLastCalledWith(CANVAS_TOOLBAR, ["pen", "select", "hand"]);
  });

  it("vuota, la colonna di serie: tutte le caselle accese", async () => {
    await openPanel([toolbar([])]);
    for (const tool of ALL_TOOLS) expect(box(tool).checked, tool).toBe(true);
  });

  it("tolto uno strumento dalla colonna di serie restano gli altri, nel suo ordine", async () => {
    await openPanel([toolbar([])]);
    box("hand").click();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalled());
    expect(fake.setSetting).toHaveBeenLastCalledWith(CANVAS_TOOLBAR, ["select", "lasso", "pen", "highlighter", "eraser", "text", "connect"]);
  });

  it("uno strumento rimesso va in fondo", async () => {
    await openPanel([toolbar(["select", "lasso", "pen", "highlighter", "eraser", "text", "connect"])]);
    box("hand").click();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalled());
    expect(fake.setSetting).toHaveBeenLastCalledWith(CANVAS_TOOLBAR, [...["select", "lasso", "pen", "highlighter", "eraser", "text", "connect"], "hand"]);
  });

  it("la Selezione c'è sempre: la sua casella è accesa e ferma, e tolto l'ultimo strumento resta lei", async () => {
    await openPanel([toolbar(["pen"])]);
    expect(box("select").checked).toBe(true);
    expect(box("select").disabled).toBe(true);
    box("pen").click();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalled());
    expect(fake.setSetting).toHaveBeenLastCalledWith(CANVAS_TOOLBAR, ["select"]);
  });

  it("con soli nomi sconosciuti la colonna è quella di serie, e le caselle la mostrano", async () => {
    await openPanel([toolbar(["domani"])]);
    expect(box("pen").checked).toBe(true);
    expect(box("hand").checked).toBe(true);
  });

  it("il predefinito accanto a «Azzera» dice quelli di serie", async () => {
    await openPanel([toolbar(["pen"])]);
    const row = document.querySelector<HTMLElement>(`[data-setting-key="${CANVAS_TOOLBAR}"]`)!;
    expect(row.querySelector(".setting-default")?.textContent).toBe("Predefinito: Quelli di serie");
  });
});

describe("il focus resta sulla riga (A03)", () => {
  function toggleEntry(key: string, value: boolean): SettingEntry {
    return {
      spec: {
        key,
        label: key,
        description: "",
        group: "File",
        scope: "vault",
        kind: { kind: "toggle", default: false },
        program_writable: false,
      },
      value,
      source: "default",
    };
  }

  it("checkbox: resta dopo la scrittura", async () => {
    fake.setSetting.mockImplementation(async (key: string, value: boolean) => {
      const entry = fake.entries.find((candidate) => candidate.spec.key === key)!;
      (entry as unknown as SettingEntry).value = value;
    });
    await openPanel([toggleEntry("a.first", false), toggleEntry("b.second", false)]);

    const first = document.getElementById("setting-a.first") as HTMLInputElement;
    first.focus();
    first.checked = true;
    first.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => {
      expect(document.activeElement?.id).toBe("setting-a.first");
    });
    expect(document.activeElement).not.toBe(document.body);
  });

  const FIRST = "a.first";
  const SECOND = "b.second";
  const control = (key: string) => document.getElementById(`setting-${key}`) as HTMLInputElement;
  const stored = (key: string) =>
    fake.entries.find((candidate) => candidate.spec.key === key) as unknown as SettingEntry;
  const settled = (key: string) => control(key).closest(".setting-row")?.getAttribute("aria-busy") === null;

  /// L'osservatore `setting_changed` dell'ultimo pannello montato: è la stessa
  /// via del backend vero, che emette l'evento dopo ogni scrittura e per ogni
  /// cambio da fuori (un comando, un'altra finestra); il pannello rilegge e
  /// ricostruisce tutte le righe.
  function settingChanged(key: string): void {
    const call = [...vi.mocked(onEvent).mock.calls].reverse().find(([name]) => name === "setting_changed");
    expect(call, "il pannello ascolta setting_changed").toBeDefined();
    (call![1] as (event: { type: "setting_changed"; key: string; scope: "vault" }) => void)({
      type: "setting_changed",
      key,
      scope: "vault",
    });
  }

  async function openToggles(): Promise<HTMLInputElement> {
    fake.setSetting.mockImplementation(async (key: string, value: boolean) => {
      stored(key).value = value;
      stored(key).source = "vault";
    });
    await openPanel([toggleEntry(FIRST, false), toggleEntry(SECOND, false)]);
    const first = control(FIRST);
    expect(first.getAttribute("role")).toBe("switch");
    first.focus();
    expect(document.activeElement).toBe(first);
    return first;
  }

  it("Spazio (il click nativo della casella): il valore cambia e il fuoco resta", async () => {
    const first = await openToggles();
    first.click();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalledWith(FIRST, true));
    await vi.waitFor(() => expect(control(FIRST)).not.toBe(first));
    await vi.waitFor(() => expect(settled(FIRST)).toBe(true));
    expect(control(FIRST).checked).toBe(true);
    expect(document.activeElement).toBe(control(FIRST));
  });

  it("Invio sull'interruttore: lo commuta e il fuoco resta", async () => {
    const first = await openToggles();
    first.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalledWith(FIRST, true));
    await vi.waitFor(() => expect(control(FIRST)).not.toBe(first));
    await vi.waitFor(() => expect(settled(FIRST)).toBe(true));
    expect(control(FIRST).checked).toBe(true);
    expect(document.activeElement).toBe(control(FIRST));
  });

  it("il valore salvato che torna dall'host con setting_changed ridisegna la riga e il fuoco resta", async () => {
    const first = await openToggles();
    stored(FIRST).value = true;
    stored(FIRST).source = "vault";
    settingChanged(FIRST);
    await vi.waitFor(() => expect(control(FIRST)).not.toBe(first));
    expect(control(FIRST).checked).toBe(true);
    expect(document.activeElement).toBe(control(FIRST));
  });

  it("un setting_changed per un'altra chiave rifà solo quella riga, e il fuoco resta", async () => {
    const first = await openToggles();
    stored(SECOND).value = true;
    settingChanged(SECOND);
    await vi.waitFor(() => expect(control(SECOND).checked).toBe(true));
    expect(control(FIRST)).toBe(first);
    expect(document.activeElement).toBe(first);
  });

  it("un setting_changed senza chiave ridisegna tutto, e il fuoco resta sulla riga", async () => {
    const first = await openToggles();
    settingChanged("");
    await vi.waitFor(() => expect(control(FIRST)).not.toBe(first));
    expect(document.activeElement).toBe(control(FIRST));
  });

  it("Spazio e subito dopo il setting_changed della scrittura: il fuoco resta", async () => {
    const first = await openToggles();
    first.click();
    settingChanged(FIRST);
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalledWith(FIRST, true));
    await vi.waitFor(() => expect(control(FIRST)).not.toBe(first));
    await vi.waitFor(() => expect(settled(FIRST)).toBe(true));
    expect(control(FIRST).checked).toBe(true);
    expect(document.activeElement).toBe(control(FIRST));
  });

  it("una scrittura rifiutata: l'esito sotto la riga, il valore autorevole e il fuoco sulla casella", async () => {
    const first = await openToggles();
    fake.setSetting.mockImplementation(async () => {
      throw new Error("disco pieno");
    });
    first.click();
    await vi.waitFor(() =>
      expect(control(FIRST).closest(".setting-row")?.querySelector(".setting-error")).not.toBeNull(),
    );
    expect(control(FIRST).checked).toBe(false);
    expect(document.activeElement).toBe(control(FIRST));
  });

  it("l'ultima casella di una sezione lunga, dopo lo scorrimento: Spazio la commuta, fuoco e scorrimento restano", async () => {
    // Sul banco (#237 A03) la casella dei numeri di riga, ultima della
    // sezione Editor e a 1900 px di scorrimento: dopo Spazio e Invio il fuoco
    // era sul controllo nuovo della stessa riga. Qui la stessa prova senza
    // geometria: happy-dom non scorre, lo scorrimento si finge.
    fake.setSetting.mockImplementation(async (key: string, value: boolean) => {
      stored(key).value = value;
      stored(key).source = "vault";
    });
    const keys = Array.from({ length: 12 }, (_, i) => `c.toggle-${String(i).padStart(2, "0")}`);
    await openPanel(keys.map((key) => toggleEntry(key, false)));
    const body = document.getElementById("settings-body")!;
    let top = 0;
    Object.defineProperty(body, "scrollTop", { configurable: true, get: () => top, set: (v: number) => { top = v; } });
    const last = keys[keys.length - 1]!;
    const box = control(last);
    top = 900;
    box.focus();
    box.click();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalledWith(last, true));
    await vi.waitFor(() => expect(settled(last)).toBe(true));
    expect(control(last).checked).toBe(true);
    expect(document.activeElement).toBe(control(last));
    expect(top).toBe(900);
    // E se il corpo si ridisegna intero (un evento senza chiave), lo stesso.
    const before = control(last);
    settingChanged("");
    await vi.waitFor(() => expect(control(last)).not.toBe(before));
    expect(document.activeElement).toBe(control(last));
    expect(top).toBe(900);
  });

  it("il fuoco fuori dal corpo non si sposta al ridisegno", async () => {
    await openToggles();
    const close = document.querySelector<HTMLButtonElement>("#settings-close")!;
    close.focus();
    settingChanged(SECOND);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement).toBe(close);
  });
});

describe("la bozza di un campo sopravvive al ridisegno (#401)", () => {
  const DIARY = "journal.folder";
  const OTHER = "z.other";
  const SIZE = "editor.size";
  const control = (key: string) => document.getElementById(`setting-${key}`) as HTMLInputElement;
  const stored = (key: string) =>
    fake.entries.find((candidate) => candidate.spec.key === key) as unknown as SettingEntry;

  function entry(key: string, kind: SettingEntry["spec"]["kind"], value: SettingEntry["value"]): SettingEntry {
    return {
      spec: { key, label: key, description: "", group: "File", scope: "vault", kind, program_writable: false },
      value,
      source: "default",
    };
  }

  /// Come `settingChanged` qui sopra: la via del backend vero.
  function settingChanged(key: string): void {
    const call = [...vi.mocked(onEvent).mock.calls].reverse().find(([name]) => name === "setting_changed");
    expect(call, "il pannello ascolta setting_changed").toBeDefined();
    (call![1] as (event: { type: "setting_changed"; key: string; scope: "vault" }) => void)({
      type: "setting_changed",
      key,
      scope: "vault",
    });
  }

  /// Un evento senza chiave: «può essere cambiato tutto», e il corpo si
  /// ridisegna intero. È la via in cui ogni bozza deve passare al controllo nuovo.
  function redrawAll(): void {
    settingChanged("");
  }

  /// Scrive come una persona: il valore cambia e parte `input`, ma niente
  /// `change` — il campo non è ancora uscito né ha avuto Invio.
  function type(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  async function openText(): Promise<HTMLInputElement> {
    fake.setSetting.mockImplementation(async (key: string, value: SettingEntry["value"]) => {
      stored(key).value = value;
      stored(key).source = "vault";
    });
    await openPanel([
      entry(DIARY, { kind: "text", default: "Diario" }, "Diario"),
      entry(OTHER, { kind: "toggle", default: false }, false),
    ]);
    const input = control(DIARY);
    input.focus();
    type(input, "Diario/2026");
    input.setSelectionRange(3, 5);
    return input;
  }

  it("un setting_changed di un'altra chiave non tocca la riga in cui si scrive", async () => {
    const before = await openText();
    stored(OTHER).value = true;
    settingChanged(OTHER);
    await vi.waitFor(() => expect(control(OTHER).checked).toBe(true));
    expect(control(DIARY)).toBe(before);
    expect(before.value).toBe("Diario/2026");
    expect(document.activeElement).toBe(before);
    expect([before.selectionStart, before.selectionEnd]).toEqual([3, 5]);
    expect(fake.setSetting).not.toHaveBeenCalled();
  });

  it("un ridisegno intero non cancella il testo non salvato, e fuoco e selezione restano", async () => {
    const before = await openText();
    stored(OTHER).value = true;
    redrawAll();
    await vi.waitFor(() => expect(control(OTHER).checked).toBe(true));
    const after = control(DIARY);
    expect(after).not.toBe(before);
    expect(after.value).toBe("Diario/2026");
    expect(document.activeElement).toBe(after);
    expect([after.selectionStart, after.selectionEnd]).toEqual([3, 5]);
    // La bozza resta bozza: nessuna scrittura partita da sola.
    expect(fake.setSetting).not.toHaveBeenCalled();
    expect(document.getElementById(`setting-${DIARY}-changed`)).toBeNull();
  });

  it("il change che Chromium manda al campo tolto col fuoco non salva la bozza da solo", async () => {
    const before = await openText();
    // Chromium, togliendo il campo che ha il fuoco, gli dà `blur` e `change`
    // mentre è ancora nel documento; happy-dom no, e qui lo si rifà.
    const body = document.getElementById("settings-body")!;
    const replace = body.replaceChildren.bind(body);
    body.replaceChildren = (...nodes: (Node | string)[]) => {
      // Una volta sola, al primo ridisegno: quello per l'altra chiave.
      body.replaceChildren = replace;
      const focused = document.activeElement;
      if (focused instanceof HTMLInputElement && body.contains(focused)) {
        focused.dispatchEvent(new Event("change", { bubbles: true }));
      }
      replace(...nodes);
    };
    redrawAll();
    await vi.waitFor(() => expect(control(DIARY)).not.toBe(before));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fake.setSetting).not.toHaveBeenCalled();
    expect(control(DIARY).value).toBe("Diario/2026");
  });

  it("la bozza ripristinata si salva ancora uscendo dal campo, come prima del ridisegno", async () => {
    const before = await openText();
    redrawAll();
    await vi.waitFor(() => expect(control(DIARY)).not.toBe(before));
    expect(document.activeElement).toBe(control(DIARY));
    control(DIARY).blur();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalledWith(DIARY, "Diario/2026"));
    expect(fake.setSetting).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(control(DIARY).closest(".setting-row")?.getAttribute("aria-busy")).toBeNull());
    expect(control(DIARY).value).toBe("Diario/2026");
  });

  it("la bozza ripristinata si salva con Invio", async () => {
    const before = await openText();
    redrawAll();
    await vi.waitFor(() => expect(control(DIARY)).not.toBe(before));
    control(DIARY).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    control(DIARY).dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalledWith(DIARY, "Diario/2026"));
    expect(fake.setSetting).toHaveBeenCalledTimes(1);
  });

  it("il valore salvato della sua chiave cambia da fuori: la riga col fuoco resta, la bozza pure, e una riga lo dice", async () => {
    const before = await openText();
    stored(DIARY).value = "Quaderno";
    stored(DIARY).source = "vault";
    settingChanged(DIARY);
    await vi.waitFor(() => expect(document.getElementById(`setting-${DIARY}-changed`)).not.toBeNull());
    // La riga in cui si scrive non si sostituisce: testo, fuoco e selezione
    // restano gli stessi nodi.
    expect(control(DIARY)).toBe(before);
    expect(before.value).toBe("Diario/2026");
    expect(document.activeElement).toBe(before);
    expect([before.selectionStart, before.selectionEnd]).toEqual([3, 5]);
    const note = document.getElementById(`setting-${DIARY}-changed`);
    expect(note?.textContent).toContain("cambiato altrove");
    expect(before.getAttribute("aria-describedby")?.split(" ")).toContain(note!.id);
    // Un aggiornamento per un'altra chiave, e poi un ridisegno intero, non
    // fanno sparire l'avviso: il salvato è ancora diverso da quello da cui si
    // era partiti.
    stored(OTHER).value = true;
    settingChanged(OTHER);
    await vi.waitFor(() => expect(control(OTHER).checked).toBe(true));
    expect(document.querySelectorAll(`[id="setting-${DIARY}-changed"]`)).toHaveLength(1);
    redrawAll();
    await vi.waitFor(() => expect(control(DIARY)).not.toBe(before));
    expect(control(DIARY).value).toBe("Diario/2026");
    expect(document.getElementById(`setting-${DIARY}-changed`)).not.toBeNull();
    expect(fake.setSetting).not.toHaveBeenCalled();
    // Confermata, la bozza si scrive con il testo di chi scrive.
    control(DIARY).blur();
    await vi.waitFor(() => expect(fake.setSetting).toHaveBeenCalledWith(DIARY, "Diario/2026"));
  });

  it("una scrittura della riga rifiutata: torna il valore autorevole e l'input provato sta sotto", async () => {
    const before = await openText();
    fake.setSetting.mockImplementation(async () => {
      throw new Error("disco pieno");
    });
    before.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() =>
      expect(control(DIARY).closest(".setting-row")?.querySelector(".setting-error")).not.toBeNull(),
    );
    expect(control(DIARY).value).toBe("Diario");
    expect(control(DIARY).closest(".setting-row")?.querySelector(".setting-attempted")?.textContent).toBe("Diario/2026");
  });

  it("il campo numerico accanto al cursore: la bozza resta e il cursore la segue", async () => {
    await openPanel([
      entry(SIZE, { kind: "number", default: 16, min: 10, max: 30 }, 16),
      entry(OTHER, { kind: "toggle", default: false }, false),
    ]);
    const number = control(SIZE);
    expect(number.classList.contains("setting-number")).toBe(true);
    number.focus();
    type(number, "22");
    redrawAll();
    await vi.waitFor(() => expect(control(SIZE)).not.toBe(number));
    expect(control(SIZE).value).toBe("22");
    expect((document.getElementById(`setting-${SIZE}-range`) as HTMLInputElement).value).toBe("22");
    expect(document.activeElement).toBe(control(SIZE));
    expect(fake.setSetting).not.toHaveBeenCalled();
  });

  it("la cartella esclusa ancora da aggiungere resta nel campo anche senza fuoco", async () => {
    await openPanel([listEntry(EXCLUDED, ["node_modules"]), entry(OTHER, { kind: "toggle", default: false }, false)]);
    const input = control(EXCLUDED);
    type(input, "Bozze");
    redrawAll();
    await vi.waitFor(() => expect(control(EXCLUDED)).not.toBe(input));
    expect(control(EXCLUDED).value).toBe("Bozze");
  });

  it("la riga senza fuoco che cambia da fuori si rifà da sola, e la sua bozza passa al campo nuovo", async () => {
    await openPanel([listEntry(EXCLUDED, ["node_modules"]), entry(OTHER, { kind: "toggle", default: false }, false)]);
    const input = control(EXCLUDED);
    const other = control(OTHER);
    type(input, "Bozze");
    stored(EXCLUDED).value = ["node_modules", "target"];
    stored(EXCLUDED).source = "vault";
    settingChanged(EXCLUDED);
    await vi.waitFor(() => expect(control(EXCLUDED)).not.toBe(input));
    expect(control(EXCLUDED).value).toBe("Bozze");
    expect(control(OTHER)).toBe(other);
  });

  it("chiudendo e riaprendo le impostazioni la bozza torna: nessuno l'ha lasciata", async () => {
    await openPanel([listEntry(EXCLUDED, ["node_modules"])]);
    type(control(EXCLUDED), "Bozze");
    document.querySelector<HTMLButtonElement>("#settings-close")!.click();
    document.querySelector<HTMLButtonElement>("#open-settings")!.click();
    await vi.waitFor(() => expect(control(EXCLUDED)?.value).toBe("Bozze"));
  });
});
