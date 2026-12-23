// @vitest-environment happy-dom
//
// **La shell intera** (§17.2): le Impostazioni in una linguetta quando la
// pagina se ne va. Il testo scritto e non salvato si scrive, si dice o resta,
// mai perso in silenzio; una disposizione salvata con quella linguetta si
// riapre senza rompere il resto.
//
// Una parte delle prove che montano `main.ts` sulla scocca vera contro
// l'host finto; il perché, il montaggio e gli aiuti stanno in
// `shell-e2e-support.ts`.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "./host/fake";
import type { KnownVault, SettingEntry } from "./host/contract";
import { mount, settle, waitFor, VAULT, useShellHarness } from "./shell-e2e-support";

vi.setConfig({ testTimeout: 20_000 });

const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  confirm: true,
  asked: 0,
  known: [] as KnownVault[],
  /// La chiusura della finestra, come la chiede la × del sistema.
  close: null as null | (() => Promise<boolean>),
}));

vi.mock("./host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy(
      {},
      {
        get: (_t, name: string) => (...args: unknown[]) =>
          (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
      },
    ),
    onKernelEvent: (handler: (n: unknown) => void) => now().onKernelEvent(handler as never),
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) => {
      box.close = first;
      return now().onClose(first, onFailure);
    },
    window: new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) =>
      (now().window as unknown as Record<string, (...a: unknown[]) => unknown>)[name]?.(...args) }),
  };
});
vi.mock("./host/dialog", () => ({
  confirm: async () => box.confirm,
  pickFile: async () => null,
  pickFolder: async () => null,
}));
useShellHarness(box);

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
});

const PORT = "live.port";
const FOLDERS = "files.excluded-folders";
const BODY = "appearance.body";
const CSS = "appearance.css-snippets";
const KEY = "keys.shell.settings";

function entry(key: string, label: string, kind: SettingEntry["spec"]["kind"], value: SettingEntry["value"]): SettingEntry {
  return {
    spec: { key, label, description: "", group: "Prova", scope: "machine", kind, program_writable: false },
    value,
    source: "default",
  };
}
const ENTRIES = (): SettingEntry[] => [
  entry(PORT, "Larghezza di prova", { kind: "number", default: 20, min: 10, max: 90 }, 20),
  entry(FOLDERS, "Cartelle escluse", { kind: "list", default: [] }, []),
  entry(BODY, "Corpo del testo", { kind: "number", default: 16, min: 12, max: 24 }, 16),
  entry(CSS, "Frammenti CSS", { kind: "text", default: "" }, ""),
  entry(KEY, "Apri le impostazioni", { kind: "text", default: "Mod-," }, "Mod-,"),
];

const panel = () => document.querySelector<HTMLElement>("#settings-panel")!;
const field = (key: string) => document.getElementById(`setting-${key}`) as HTMLInputElement | null;
const press = (key: string) =>
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true }),
  );
const notices = async () => (await import("./ui/notify")).recentNotices().map((each) => each.text);

async function start(prepare?: (host: FakeHost) => void): Promise<FakeHost> {
  const mounted = await mount(VAULT, ENTRIES(), undefined, [], null, [], prepare);
  stop = await mounted.startup;
  await settle();
  return mounted.host;
}

/// Apre le Impostazioni sulla pagina della riga, e ci scrive senza lasciarla.
async function type(key: string, text: string): Promise<HTMLInputElement> {
  const { openSettingsAt } = await import("./panels/settings");
  await openSettingsAt(key);
  await waitFor(`la riga ${key}`, () => field(key) !== null && !panel().hidden);
  const input = field(key)!;
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  return input;
}

const written = (host: FakeHost, key: string) =>
  host.atGate("setSetting").filter((call) => call.args[0] === key).map((call) => call.args[1]);

/// Un clic vero: il `mousedown` toglie il fuoco al campo, che manda il suo
/// `change`, e il `click` arriva quando la pagina ha già risposto.
async function mouse(target: HTMLElement | null): Promise<void> {
  leaveByMouse();
  await settle();
  target?.click();
  await settle();
}
function leaveByMouse(): void {
  const input = document.activeElement as HTMLInputElement;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.blur();
}
const escape = (input: HTMLElement) =>
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
const closeTab = () => document.querySelector<HTMLButtonElement>("#settings-close")!;
const pageButton = (page: string) => document.querySelector<HTMLElement>(`button[data-settings-page="${page}"]`)!;
const search = (query: string) => {
  const box = document.querySelector<HTMLInputElement>("#settings-search")!;
  box.value = query;
  box.dispatchEvent(new Event("input", { bubbles: true }));
};
/// L'host tiene ferma ogni scrittura finché la prova non dà l'esito.
function hold(host: FakeHost): { ok(): void; no(reason: string): void }[] {
  const waiting: { ok(): void; no(reason: string): void }[] = [];
  const real = host.module.api.setSetting;
  vi.spyOn(host.module.api, "setSetting").mockImplementation((key, value) =>
    new Promise<void>((resolve, reject) => {
      waiting.push({ ok: () => resolve(real(key, value)), no: (reason) => reject(new Error(reason)) });
    }));
  return waiting;
}

/// Riapre le Impostazioni sulla riga, come chi torna a guardare.
async function reopen(key: string): Promise<HTMLInputElement> {
  const { openSettingsAt } = await import("./panels/settings");
  await openSettingsAt(key);
  await waitFor(`la riga ${key}`, () => !panel().hidden && field(key) !== null);
  await settle();
  return field(key)!;
}

const leaves: [string, () => Promise<void>][] = [
  ["Ctrl+W", async () => void press("w")],
  ["la × della linguetta", async () => document.querySelector<HTMLButtonElement>("#settings-close")!.click()],
  ["un'altra linguetta davanti", async () => {
    const { openDocument } = await import("./state/document-controller");
    await openDocument("Riunione.md");
  }],
];

describe("il testo non salvato di un campo delle Impostazioni", () => {
  it.each(leaves)("si scrive una volta sola: %s", async (_name, leave) => {
    const host = await start();
    await type(PORT, "42");
    await leave();
    await waitFor("la linguetta non è più davanti", () => panel().hidden);
    await waitFor("il valore arriva all'host", () => written(host, PORT).length > 0);
    await settle();
    expect(written(host, PORT)).toEqual([42]);
  });

  it("si scrive anche chiudendo il riquadro", async () => {
    const host = await start();
    const registry = await import("./ui/commands");
    press("\\");
    await waitFor("due riquadri", () => document.querySelectorAll(".pane").length === 2);
    await type(PORT, "43");
    const { closePane, layout } = await import("./state/layout");
    expect(registry.allCommands().length).toBeGreaterThan(0);
    closePane(layout.focus);
    await waitFor("il riquadro si chiude", () => panel().hidden);
    await waitFor("il valore arriva all'host", () => written(host, PORT).length > 0);
    expect(written(host, PORT)).toEqual([43]);
  });

  it("un valore che non va si dice, col testo scritto", async () => {
    const host = await start();
    await type(PORT, "900");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    await settle();
    expect(written(host, PORT)).toEqual([]);
    expect((await notices()).some((text) => text.includes("Larghezza di prova") && text.includes("90") && text.includes("«900»"))).toBe(true);
  });

  it("anche un campo coi pulsanti più e meno si scrive", async () => {
    const host = await start();
    await type(BODY, "18");
    press("w");
    await waitFor("il valore arriva all'host", () => written(host, BODY).length > 0);
    await settle();
    expect(written(host, BODY)).toEqual([18]);
  });

  it("una scorciatoia che non si sa premere si dice, con la sua ragione", async () => {
    const host = await start();
    await type(KEY, "xx");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    await settle();
    expect(written(host, KEY)).toEqual([]);
    expect((await notices()).some((text) => text.includes("«xx»"))).toBe(true);
  });

  it("uno spazio in più in fondo a una scorciatoia non è un rifiuto", async () => {
    await start();
    await type(KEY, "Mod-, ");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    await settle();
    expect((await notices()).some((text) => text.includes("Avevi scritto"))).toBe(false);
  });

  it("il CSS non salvato torna nel suo campo alla riapertura, senza scriversi", async () => {
    const host = await start();
    await type(CSS, "a { color: red }");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    document.querySelector<HTMLButtonElement>("#open-settings")!.click();
    await waitFor("il testo torna", () => !panel().hidden && field(CSS)?.value === "a { color: red }");
    expect(written(host, CSS)).toEqual([]);
  });

  it("il rifiuto dell'host a linguetta chiusa si dice", async () => {
    const host = await start();
    await type(PORT, "44");
    vi.spyOn(host.module.api, "setSetting").mockRejectedValue(new Error("disco pieno"));
    press("w");
    await waitFor("l'avviso", () => document.body.textContent!.includes("disco pieno"));
    expect((await notices()).some((text) => text.includes("disco pieno") && text.includes("«44»"))).toBe(true);
  });

  it("una voce da aggiungere non si aggiunge da sé: torna nel campo alla riapertura", async () => {
    const host = await start();
    await type(FOLDERS, "Archivio");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    document.querySelector<HTMLButtonElement>("#open-settings")!.click();
    await waitFor("il campo torna col suo testo", () => !panel().hidden && field(FOLDERS)?.value === "Archivio");
    expect(written(host, FOLDERS)).toEqual([]);
  });
});

describe("la chiusura di Fub con le Impostazioni aperte", () => {
  it("scrive il testo a fuoco e poi si chiude", async () => {
    const host = await start();
    await type(PORT, "45");
    expect(await box.close!()).toBe(true);
    expect(written(host, PORT)).toEqual([45]);
  });

  it("un valore che non va la ferma, col testo nel campo; Esc lo lascia e si esce", async () => {
    const host = await start();
    await type(PORT, "900");
    expect(await box.close!()).toBe(false);
    expect((await notices()).some((text) => text.includes("Larghezza di prova") && text.includes("Esc"))).toBe(true);
    const input = field(PORT)!;
    expect(input.value).toBe("900");
    expect(document.activeElement).toBe(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(input.value).toBe("20");
    expect(await box.close!()).toBe(true);
    expect(written(host, PORT)).toEqual([]);
  });

  it("una voce da aggiungere la ferma anche a linguetta chiusa, e la riapre lì", async () => {
    await start();
    await type(FOLDERS, "Archivio");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    expect(await box.close!()).toBe(false);
    expect(panel().hidden).toBe(false);
    const input = field(FOLDERS)!;
    expect(input.value).toBe("Archivio");
    expect(document.activeElement).toBe(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(await box.close!()).toBe(true);
  });
});

describe("un testo rifiutato sotto gli occhi di chi scrive", () => {
  const refusals: [string, string, string][] = [["fuori dai limiti", "900", "90"], ["rifiutato dall'host", "44", "disco pieno"]];

  it.each(refusals)("%s, poi un clic che chiude la linguetta: l'avviso lo ridice", async (_name, text, reason) => {
    const host = await start();
    vi.spyOn(host.module.api, "setSetting").mockRejectedValue(new Error("disco pieno"));
    await type(PORT, text);
    await mouse(closeTab());
    await waitFor("la linguetta si chiude", () => panel().hidden);
    expect((await notices()).filter((each) => each.includes(`«${text}»`) && each.includes(reason))).toHaveLength(1);
  });

  it.each(refusals)("%s, poi la X della finestra: Fub resta col testo nel campo", async (_name, text) => {
    const host = await start();
    vi.spyOn(host.module.api, "setSetting").mockRejectedValue(new Error("disco pieno"));
    await type(PORT, text);
    await mouse(null);
    expect(field(PORT)!.value).toBe("20");
    expect(await box.close!()).toBe(false);
    expect(field(PORT)!.value).toBe(text);
    expect(document.activeElement).toBe(field(PORT));
    escape(field(PORT)!);
    expect(field(PORT)!.value).toBe("20");
    expect(await box.close!()).toBe(true);
  });
});

describe("il testo di un campo che aspetta un pulsante", () => {
  it("passa da una pagina all'altra delle Impostazioni", async () => {
    await start();
    await type(FOLDERS, "Archivio");
    await mouse(pageButton("info"));
    await waitFor("l'altra pagina", () => field(FOLDERS) === null);
    const { openSettingsAt } = await import("./panels/settings");
    await openSettingsAt(FOLDERS);
    expect(field(FOLDERS)!.value).toBe("Archivio");
  });

  it("resta mentre si cerca nelle Impostazioni, e dopo", async () => {
    await start();
    await type(FOLDERS, "Archivio");
    search("cartelle escluse");
    expect(field(FOLDERS)!.value).toBe("Archivio");
    search("larghezza di prova");
    expect(field(FOLDERS)).toBeNull();
    search("");
    const { openSettingsAt } = await import("./panels/settings");
    await openSettingsAt(FOLDERS);
    expect(field(FOLDERS)!.value).toBe("Archivio");
  });

  it("la chiusura di Fub lo riapre anche con una ricerca attiva", async () => {
    await start();
    await type(FOLDERS, "Archivio");
    search("larghezza di prova");
    expect(await box.close!()).toBe(false);
    expect(document.activeElement).toBe(field(FOLDERS));
    expect(field(FOLDERS)!.value).toBe("Archivio");
    escape(field(FOLDERS)!);
    expect(await box.close!()).toBe(true);
  });

  it("confermato e scritto a linguetta chiusa, non torna come bozza", async () => {
    const host = await start();
    const writes = hold(host);
    const input = await type(FOLDERS, "Archivio");
    input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    expect(writes).toHaveLength(1);
    closeTab().click();
    await waitFor("la linguetta si chiude", () => panel().hidden);
    writes[0]!.ok();
    await settle();
    expect(await box.close!()).toBe(true);
    const { openSettingsAt } = await import("./panels/settings");
    await openSettingsAt(FOLDERS);
    expect(field(FOLDERS)!.value).toBe("");
  });

  it("confermato e rifiutato a linguetta chiusa, si dice e torna nel campo", async () => {
    const host = await start();
    const writes = hold(host);
    const input = await type(FOLDERS, "Archivio");
    input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    closeTab().click();
    await waitFor("la linguetta si chiude", () => panel().hidden);
    writes[0]!.no("disco pieno");
    await settle();
    expect((await notices()).some((text) => text.includes("disco pieno") && text.includes("«Archivio»"))).toBe(true);
    expect(await box.close!()).toBe(false);
    expect(field(FOLDERS)!.value).toBe("Archivio");
  });
});

describe("una scrittura in volo", () => {
  it("rifiutata dopo la linguetta chiusa ferma la chiusura di Fub", async () => {
    const host = await start();
    const writes = hold(host);
    await type(PORT, "44");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    await waitFor("la scrittura parte", () => writes.length === 1);
    const closing = box.close!();
    await settle();
    writes[0]!.no("disco pieno");
    expect(await closing).toBe(false);
    expect(field(PORT)!.value).toBe("44");
    expect(document.activeElement).toBe(field(PORT));
  });

  it("senza risposta ferma la prima chiusura, e la seconda esce", async () => {
    const host = await start();
    hold(host);
    await type(PORT, "44");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    await settle();
    vi.useFakeTimers();
    try {
      const first = box.close!();
      await vi.advanceTimersByTimeAsync(21_000);
      expect(await first).toBe(false);
      expect((await notices()).some((text) => text.includes("Larghezza di prova"))).toBe(true);
      const second = box.close!();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await second).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([["accettata", true], ["rifiutata", false]] as const)("%s, non copre il testo battuto intanto", async (_name, ok) => {
    const host = await start();
    const writes = hold(host);
    await type(PORT, "42");
    leaveByMouse();
    await waitFor("la scrittura parte", () => writes.length === 1);
    const input = field(PORT)!;
    input.focus();
    input.value = "43";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    if (ok) writes[0]!.ok();
    else writes[0]!.no("disco pieno");
    await settle();
    expect(field(PORT)!.value).toBe("43");
    expect(document.activeElement).toBe(field(PORT));
    expect(field(PORT)!.closest(".setting-row")!.hasAttribute("aria-busy")).toBe(false);
    vi.mocked(host.module.api.setSetting).mockRestore();
    expect(await box.close!()).toBe(true);
    expect(written(host, PORT).slice(-1)).toEqual([43]);
  });

  it("di una scelta senza testo si aspetta, e se è rifiutata Fub resta e lo dice", async () => {
    const host = await start();
    const writes = hold(host);
    const { writeRow, openSettingsAt } = await import("./panels/settings");
    const { api } = await import("./host/ipc");
    await openSettingsAt(PORT);
    void writeRow(PORT, "50", () => api.setSetting(PORT, 50));
    await settle();
    const closing = box.close!();
    await settle();
    writes[0]!.no("disco pieno");
    expect(await closing).toBe(false);
    expect((await notices()).some((text) => text.includes("Larghezza di prova") && text.includes("disco pieno"))).toBe(true);
    expect(await box.close!()).toBe(true);
  });

  it("di un vault che si è chiuso non mette il suo errore nelle righe del nuovo", async () => {
    const host = await start();
    const writes = hold(host);
    await type(PORT, "44");
    leaveByMouse();
    await waitFor("la scrittura parte", () => writes.length === 1);
    host.emit({ type: "vault_closed", root: "/vecchio" });
    host.emit({ type: "vault_opened", root: "/nuovo" } as never);
    await waitFor("le Impostazioni si chiudono", () => panel().hidden);
    writes[0]!.no("disco pieno");
    await settle();
    const { openSettingsAt } = await import("./panels/settings");
    await openSettingsAt(PORT);
    expect(field(PORT)!.closest(".setting-row")!.querySelector(".setting-error")).toBeNull();
    expect((await notices()).some((text) => text.includes("disco pieno") && text.includes("44"))).toBe(true);
  });
});

/// Batte in un campo già aperto.
function retype(key: string, text: string): void {
  const input = field(key)!;
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
const error = (key: string) => field(key)!.closest(".setting-row")!.querySelector(".setting-error")?.textContent ?? "";
/// Un host che non risponde mai: prima si aspetta quanto dice la chiusura.
async function closeMuted(): Promise<boolean> {
  vi.useFakeTimers();
  try {
    const closing = box.close!();
    await vi.advanceTimersByTimeAsync(21_000);
    return await closing;
  } finally {
    vi.useRealTimers();
  }
}

describe("la seconda chiusura di fila esce, dopo che la prima ha detto che cosa si lascia", () => {
  /// Porta le Impostazioni nel caso, e dice che cosa la prima chiusura nomina.
  const cases: [string, (host: FakeHost) => Promise<string[]>][] = [
    ["l'host non risponde", async (host) => {
      hold(host);
      await type(PORT, "44");
      await mouse(null);
      return ["Larghezza di prova"];
    }],
    ["un rifiuto, un nuovo tentativo e l'host che tace", async (host) => {
      const writes = hold(host);
      await type(PORT, "44");
      await mouse(null);
      writes[0]!.no("disco pieno");
      await settle();
      expect(await box.close!()).toBe(false);
      expect(field(PORT)!.value).toBe("44");
      await mouse(null);
      expect(writes).toHaveLength(2);
      return ["Larghezza di prova"];
    }],
    ["un testo da aggiungere in una riga spenta", async (host) => {
      await host.module.api.setSetting(FOLDERS, ["Uno"]);
      await type(FOLDERS, "Due");
      hold(host);
      field(FOLDERS)!.closest(".setting-row")!.querySelector<HTMLButtonElement>("li button, .setting-list button")!.click();
      await settle();
      expect(field(FOLDERS)!.disabled).toBe(true);
      return ["Cartelle escluse"];
    }],
    ["un campo che la pagina non ha più", async (host) => {
      await type(FOLDERS, "Due");
      press("w");
      await waitFor("la linguetta si chiude", () => panel().hidden);
      const real = host.module.api.queryIndex;
      vi.spyOn(host.module.api, "queryIndex").mockImplementation(async (...args) => {
        const result = await real(...args);
        return result.kind === "settings" ? { ...result, value: result.value.filter((each) => each.spec.key !== FOLDERS) } : result;
      });
      return ["Cartelle escluse", "«Due»"];
    }],
  ];
  it.each(cases)("%s", async (_name, prepare) => {
    const host = await start();
    const named = await prepare(host);
    expect(await closeMuted()).toBe(false);
    const said = (await notices()).join("\n");
    for (const each of named) expect(said).toContain(each);
    // Il clic sulla X non è chi tocca ancora qualcosa.
    window.dispatchEvent(new Event("pointerdown"));
    expect(await closeMuted()).toBe(true);
  });

  it("un testo che nessuno conferma la ferma ogni volta, ed Esc lo lascia", async () => {
    await start();
    await type(FOLDERS, "Due");
    const { t } = await import("./i18n/strings");
    for (let time = 0; time < 3; time++) {
      expect(await box.close!()).toBe(false);
      expect((await notices()).join("\n")).toContain(`Cartelle escluse: ${t("document.held_unconfirmed")}`);
      expect(document.activeElement).toBe(field(FOLDERS));
    }
    escape(field(FOLDERS)!);
    expect(await box.close!()).toBe(true);
  });

  it("un rifiuto arrivato quando chi chiudeva ha già rinunciato si dice, e non riapre la linguetta", async () => {
    const host = await start();
    const writes = hold(host);
    await type(PORT, "44");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    await waitFor("la scrittura parte", () => writes.length === 1);
    expect(await closeMuted()).toBe(false);
    // Spento l'orologio finto il tempo torna indietro: resta dopo la chiusura.
    const later = Date.now() + 21_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    writes[0]!.no("disco pieno");
    await settle();
    vi.mocked(Date.now).mockRestore();
    expect(panel().hidden).toBe(true);
    expect((await notices()).filter((text) => text.includes("disco pieno") && text.includes("«44»"))).toHaveLength(1);
    expect(await box.close!()).toBe(true);
  });

  it("due testi fermi si dicono insieme, e nessuno si perde", async () => {
    await start();
    await type(FOLDERS, "Due");
    await type(CSS, "a { color: red }");
    expect(await box.close!()).toBe(false);
    const said = (await notices())[0]!;
    expect(said).toContain("Cartelle escluse");
    expect(said).toContain("Frammenti CSS");
    // Uno alla volta, ognuno riaperto nel suo campo.
    const first = document.activeElement as HTMLInputElement;
    expect([field(FOLDERS), field(CSS)]).toContain(first);
    escape(first);
    expect(await box.close!()).toBe(false);
    const second = document.activeElement as HTMLInputElement;
    expect(second.id).not.toBe(first.id);
    expect(["Due", "a { color: red }"]).toContain(second.value);
    escape(second);
    expect(await box.close!()).toBe(true);
  });

  it("un testo rifiutato la ferma ogni volta, ed Esc lo lascia anche mentre riparte", async () => {
    const host = await start();
    const writes = hold(host);
    await type(PORT, "44");
    await mouse(null);
    writes[0]!.no("disco pieno");
    await settle();
    expect(await box.close!()).toBe(false);
    await mouse(null);
    expect(writes).toHaveLength(2);
    field(PORT)!.focus();
    escape(field(PORT)!);
    expect(field(PORT)!.value).toBe("20");
    writes[1]!.no("disco pieno");
    await settle();
    expect(await box.close!()).toBe(true);
  });
});

/// Le Impostazioni e un campo qualunque nella stessa chiusura: un host muto, una
/// risposta fra le due e una scrittura nuova devono avere lo stesso esito. Se le
/// Impostazioni tornassero ad avere una regola loro, qui si separano.
describe("la regola di un host che tace è quella di ogni campo aperto", () => {
  async function both(host: FakeHost) {
    const writes = hold(host);
    await type(PORT, "44");
    await mouse(null);
    const { declareField } = await import("./state/open-fields");
    const { t } = await import("./i18n/strings");
    const plain = { holds: true, mark: {}, answer: () => {} };
    let done: Promise<void>;
    const fly = () => {
      plain.mark = {};
      done = new Promise<void>((resolve) => {
        plain.answer = () => { plain.holds = false; resolve(); };
      });
    };
    fly();
    const undeclare = declareField({
      name: () => "Campo qualunque",
      holds: () => plain.holds,
      text: () => null,
      mark: () => plain.mark,
      commit: () => done,
    });
    const silent = t("document.held_no_answer");
    const last = async () => (await notices()).find((text) => text.includes("Campo qualunque")) ?? "";
    /// L'avviso dà ai due la stessa frase, o la dà a uno solo.
    const says = async (reason: string, ...names: string[]) => {
      const text = await last();
      return names.every((name) => text.includes(t("document.held", { doc: name, reason })));
    };
    return { writes, plain, fly, undeclare, says, silent, leave: t("document.held_leave", { reason: silent }) };
  }
  const NAMES = ["Larghezza di prova", "Campo qualunque"];
  /// Quanto ci mette la chiusura, con l'esito.
  async function timed(during?: () => void): Promise<[boolean, number]> {
    vi.useFakeTimers();
    try {
      const from = Date.now();
      let took = 0;
      const closing = box.close!().then((out) => { took = Date.now() - from; return out; });
      await vi.advanceTimersByTimeAsync(1_000);
      during?.();
      await vi.advanceTimersByTimeAsync(24_000);
      return [await closing, took];
    } finally {
      vi.useRealTimers();
    }
  }

  it("la prima chiusura lo dice di tutti e due, la seconda aspetta poco ed esce", async () => {
    const two = await both(await start());
    const { HELD_WAIT_MS, LEAVE_WAIT_MS } = await import("./state/document-session-held");
    const [first, long] = await timed();
    expect(first).toBe(false);
    expect(long).toBeGreaterThanOrEqual(HELD_WAIT_MS);
    expect(await two.says(two.leave, ...NAMES)).toBe(true);
    const [second, short] = await timed();
    expect(second).toBe(true);
    expect(short).toBeLessThan(LEAVE_WAIT_MS + 1_000);
    two.undeclare();
  });

  it("una risposta fra le due si salva, e la seconda esce senza lasciare niente", async () => {
    const host = await start();
    const two = await both(host);
    expect((await timed())[0]).toBe(false);
    two.writes[0]!.ok();
    two.plain.answer();
    await settle();
    expect(await box.close!()).toBe(true);
    const { settings } = await import("./host/query");
    expect((await settings()).find((each) => each.spec.key === PORT)!.value).toBe(44);
    two.undeclare();
  });

  it("una scrittura partita durante l'attesa ha la sua, prima di potersi lasciare", async () => {
    const host = await start();
    const two = await both(host);
    expect((await timed(() => {
      retype(PORT, "45");
      leaveByMouse();
      two.fly();
    }))[0]).toBe(false);
    expect(await two.says(two.silent, ...NAMES)).toBe(true);
    expect(await two.says(two.leave, NAMES[0]!)).toBe(false);
    expect((await timed())[0]).toBe(false);
    expect(await two.says(two.leave, ...NAMES)).toBe(true);
    expect((await timed())[0]).toBe(true);
    two.undeclare();
  });
});

describe("il testo di un campo, fra più gesti", () => {
  it("Esc in una scorciatoia lascia il testo", async () => {
    const host = await start();
    await type(KEY, "xx");
    escape(field(KEY)!);
    expect(field(KEY)!.value).toBe("Mod-,");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    expect(await box.close!()).toBe(true);
    expect(written(host, KEY)).toEqual([]);
  });

  it("in fila dietro un altro, si dice quando il vault si chiude", async () => {
    const host = await start();
    const writes = hold(host);
    await type(PORT, "42");
    await mouse(null);
    retype(PORT, "43");
    await mouse(null);
    host.emit({ type: "vault_closed", root: "/vecchio" });
    host.emit({ type: "vault_opened", root: "/nuovo" } as never);
    await waitFor("le Impostazioni si chiudono", () => panel().hidden);
    writes[0]!.ok();
    await settle();
    expect(writes).toHaveLength(1);
    expect((await notices()).filter((text) => text.includes("«43»"))).toHaveLength(1);
  });

  it("il CSS rifiutato dopo un cambio di vault si dice", async () => {
    const host = await start();
    const writes = hold(host);
    const { DEFAULT_CSS_SNIPPETS } = await import("./theme/snippets");
    const input = await type(CSS, DEFAULT_CSS_SNIPPETS);
    const { t } = await import("./i18n/strings");
    [...input.closest(".setting-row")!.querySelectorAll("button")].find((each) => each.textContent === t("settings.css.save"))!.click();
    await settle();
    expect(writes).toHaveLength(1);
    host.emit({ type: "vault_closed", root: "/vecchio" });
    host.emit({ type: "vault_opened", root: "/nuovo" } as never);
    await waitFor("le Impostazioni si chiudono", () => panel().hidden);
    writes[0]!.no("disco pieno");
    await settle();
    expect((await notices()).filter((text) => text.includes("disco pieno") && text.includes(`«${DEFAULT_CSS_SNIPPETS}`))).toHaveLength(1);
  });

  it("rifiutato mentre quello di prima è in volo, tiene il suo motivo", async () => {
    const host = await start();
    const writes = hold(host);
    await type(PORT, "42");
    await mouse(null);
    retype(PORT, "900");
    await mouse(null);
    writes[0]!.ok();
    await settle();
    expect(field(PORT)!.value).toBe("42");
    expect(error(PORT)).toContain("900");
    expect(await box.close!()).toBe(false);
    expect(field(PORT)!.value).toBe("900");
  });

  it("di prima, ribattuto mentre parte il testo vuoto, si scrive", async () => {
    const host = await start();
    const writes = hold(host);
    await type(KEY, "");
    await mouse(null);
    expect(writes).toHaveLength(1);
    retype(KEY, "Mod-,");
    writes[0]!.ok();
    await settle();
    expect(field(KEY)!.value).toBe("Mod-,");
    vi.mocked(host.module.api.setSetting).mockRestore();
    expect(await box.close!()).toBe(true);
    const { settings } = await import("./host/query");
    expect((await settings()).find((each) => each.spec.key === KEY)!.value).toBe("Mod-,");
  });

  it("rifiutato, resta se il valore cambia da fuori, e la riga lo dice", async () => {
    const host = await start();
    await type(PORT, "900");
    await mouse(null);
    await settle();
    await host.module.api.setSetting(PORT, 30);
    await waitFor("il testo torna nel campo", () => field(PORT)!.value === "900");
    expect(document.getElementById(`setting-${PORT}-changed`)?.textContent).toContain("cambiato");
  });

  const own: [string, () => Promise<void>][] = [
    ["«Azzera» della riga", async () => {
      field(PORT)!.closest(".setting-row")!.querySelector<HTMLButtonElement>(".setting-reset")!.click();
    }],
    ["«Ripristina gruppo» della sezione", async () => {
      field(PORT)!.closest(".settings-section")!.querySelector<HTMLButtonElement>(".settings-section-reset")!.click();
    }],
    ["«Ripristina gruppo» della pagina", async () => {
      document.querySelector<HTMLButtonElement>(".settings-page-reset")!.click();
    }],
  ];
  it.each(own)("rifiutato, finisce con %s", async (_name, gesture) => {
    const host = await start();
    await host.module.api.setSetting(PORT, 30);
    await type(PORT, "900");
    await mouse(null);
    await gesture();
    await waitFor("il valore di serie", () => field(PORT)!.value === "20");
    await settle();
    expect(error(PORT)).toBe("");
    expect(await box.close!()).toBe(true);
  });
});

describe("riaprendo dopo un rifiuto a linguetta chiusa", () => {
  // Il pannello chiuso tiene il corpo di prima, col testo nel campo.
  it.each([[BODY, "999", "16"], [PORT, "900", "20"], [KEY, "xx", "Mod-,"]])("%s mostra il valore salvato, col motivo", async (key, text, saved) => {
    const host = await start();
    await type(key, text);
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    const input = await reopen(key);
    expect(input.value).toBe(saved);
    expect(error(key)).toContain(text);
    expect(written(host, key)).toEqual([]);
    expect(await box.close!()).toBe(true);
  });

  it("lo stesso se il rifiuto è dell'host, arrivato dopo", async () => {
    const host = await start();
    const writes = hold(host);
    await type(PORT, "44");
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    await waitFor("la scrittura parte", () => writes.length === 1);
    writes[0]!.no("disco pieno");
    await settle();
    expect((await reopen(PORT)).value).toBe("20");
    expect(error(PORT)).toContain("disco pieno");
    expect(error(PORT)).toContain("44");
  });

  it("lo stesso se il campo è di una pagina che si è lasciata", async () => {
    const host = await start();
    const writes = hold(host);
    await type(PORT, "44");
    await mouse(pageButton("info"));
    await waitFor("l'altra pagina", () => field(PORT) === null);
    press("w");
    await waitFor("la linguetta si chiude", () => panel().hidden);
    writes[0]!.no("disco pieno");
    await settle();
    expect((await reopen(PORT)).value).toBe("20");
    expect(error(PORT)).toContain("disco pieno");
  });
});

describe("la linguetta delle Impostazioni nella disposizione", () => {
  const count = async () => {
    const { layout } = await import("./state/layout");
    return Object.values(layout.panes).flatMap((pane) => pane.tabs).filter((tab) => tab.k === "shell").length;
  };

  it("già aperta in un altro riquadro torna davanti lì, senza un doppione", async () => {
    await start();
    press("\\");
    await waitFor("due riquadri", () => document.querySelectorAll(".pane").length === 2);
    const { focusPane, layout } = await import("./state/layout");
    const { openDocument } = await import("./state/document-controller");
    document.querySelector<HTMLButtonElement>("#open-settings")!.click();
    await waitFor("le Impostazioni si aprono", () => !panel().hidden);
    const home = layout.focus;
    await openDocument("Riunione.md");
    await waitFor("la nota passa davanti", () => panel().hidden);
    focusPane(Object.keys(layout.panes).find((id) => id !== home)!);
    await settle();
    document.querySelector<HTMLButtonElement>("#open-settings")!.click();
    await waitFor("tornano davanti", () => !panel().hidden);
    expect((await import("./state/layout")).layout.focus).toBe(home);
    expect(await count()).toBe(1);
  });

  it("salvata in una sessione si riapre accanto alle note, e non si salva di nuovo", async () => {
    const saved = {
      tree: { k: "leaf", pane: "p1" },
      panes: {
        p1: {
          tabs: [{ k: "doc", doc: "Benvenuto.md" }, { k: "shell", shell: "settings" }, { k: "doc", doc: "Riunione.md" }],
          active: 1,
          mode: "live",
        },
      },
      focus: "p1",
    };
    const host = await start((fake) => void fake.module.api.setViewState("layout", saved));
    await waitFor("le Impostazioni si riaprono", () => !panel().hidden);
    const names = [...document.querySelectorAll(".pane .tab .tab-name")].map((tab) => tab.textContent);
    expect(names).toEqual(["Benvenuto", "Impostazioni", "Riunione"]);
    press("w");
    await waitFor("si chiudono", () => panel().hidden);
    await settle();
    expect(document.querySelectorAll(".pane .tab")).toHaveLength(2);
    const last = host.atGate("setViewState").filter((call) => call.args[0] === "layout").slice(-1)[0];
    expect(JSON.stringify(last?.args[1])).not.toContain("shell");
  });
});
