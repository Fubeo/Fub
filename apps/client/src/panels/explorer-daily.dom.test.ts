// @vitest-environment happy-dom
//
// **Il calendario delle note del giorno nell'albero**, sulla shell vera contro
// l'host finto: chi lo porta, quando cambia, e quanto costa la domanda.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "../host/fake";
import type { SettingEntry } from "../host/contract";
import { waiter } from "../test-wait";

vi.setConfig({ testTimeout: 20_000 });

const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

let activeStop: (() => void) | null = null;

vi.mock("../host/ipc", () => {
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
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) => now().onClose(first, onFailure),
    window: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
      setTitle: async () => {},
      onResize: async () => async () => {},
    },
  };
});

vi.mock("../host/dialog", () => ({
  confirm: () => Promise.resolve(true),
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

const { createFakeHost } = await import("../host/fake");
const rawHtml = (await import("../../index.html?raw")).default;



const setting = (key: string, value: string): SettingEntry =>
  ({ spec: { key, title: key, kind: { kind: "text", default: "" }, scope: "vault" }, value, source: "vault" }) as unknown as SettingEntry;

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    for (let k = 0; k < 6; k += 1) await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  }
}

const waitFor = waiter(3000);

async function start(files: readonly string[], format = "YYYY-MM-DD"): Promise<FakeHost> {
  vi.resetModules();
  const host: FakeHost = createFakeHost({
    file: Object.fromEntries(files.map((path) => [path, "testo\n"])),
    settings: [setting("daily.folder", "Diario"), setting("daily.format", format), setting("locale.first-day-of-week", "")],
  });
  box.host = host;
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
  activeStop = await (await import("../main")).startup;
  await settle();
  return host;
}

const row = (path: string) => document.querySelector<HTMLElement>(`#file-list li[data-path="${CSS.escape(path)}"] > .tree-row`);
const icon = (path: string) => row(path)!.querySelector(":scope > .row-icon");
/// Il calendario di una riga, letto dal disegno: la figura è quella di `iconEl`.
const calendar = async (path: string): Promise<boolean> => {
  const { iconEl } = await import("../ui/icons");
  return icon(path)?.querySelector("svg")?.innerHTML === iconEl("calendar")!.innerHTML;
};
async function open(...folders: string[]): Promise<void> {
  for (const folder of folders) {
    await waitFor(`la cartella ${folder}`, () => row(folder) !== null);
    row(folder)!.click();
    await waitFor(`${folder} aperta`, () => row(folder)!.parentElement!.querySelector(".tree-children > li") !== null);
  }
}

afterEach(() => {
  activeStop?.();
  activeStop = null;
  document.body.innerHTML = "";
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("il calendario di una nota del giorno", () => {
  it("lo porta la giornaliera senza icona sua; le altre note tengono il foglietto", async () => {
    await start(["Diario/2026-08-19.md", "Diario/Riunione.md", "Altro/2026-08-19.md"]);
    await open("Diario", "Altro");
    expect(await calendar("Diario/2026-08-19.md")).toBe(true);
    expect(row("Diario/2026-08-19.md")!.classList.contains("no-icon")).toBe(false);
    for (const path of ["Diario/Riunione.md", "Altro/2026-08-19.md"]) {
      expect(icon(path), path).toBeNull();
      expect(row(path)!.classList.contains("no-icon"), path).toBe(true);
    }
  });

  it("l'icona scelta vince, e tolta torna il calendario", async () => {
    await start(["Diario/2026-08-19.md"]);
    await open("Diario");
    const { state, emit } = await import("../state/store");
    state.meta.icons["Diario/2026-08-19.md"] = "🌱";
    emit("organization");
    expect(icon("Diario/2026-08-19.md")!.textContent).toBe("🌱");
    delete state.meta.icons["Diario/2026-08-19.md"];
    emit("organization");
    expect(await calendar("Diario/2026-08-19.md")).toBe(true);
  });

  it("con un formato a sottocartelle lo porta la nota in fondo, non quella a metà", async () => {
    await start(["Diario/Indice.md", "Diario/2026/08/2026-08-19.md", "Diario/2026/2026-08-19.md"], "YYYY/MM/YYYY-MM-DD");
    await open("Diario", "Diario/2026", "Diario/2026/08");
    expect(await calendar("Diario/2026/08/2026-08-19.md")).toBe(true);
    expect(icon("Diario/2026/2026-08-19.md")).toBeNull();
  });

  it("segue una nota rinominata o spostata dentro e fuori dal diario", async () => {
    await start(["Diario/2026-08-19.md", "Diario/Riunione.md", "Altro/2026-08-20.md", "Altro/Ferma.md"]);
    await open("Diario", "Altro");
    const { renameNote } = await import("../state/vault");
    await renameNote("Altro/2026-08-20.md", "Diario/2026-08-20.md");
    await waitFor("la nota entrata nel diario", () => row("Diario/2026-08-20.md") !== null);
    expect(await calendar("Diario/2026-08-20.md")).toBe(true);
    await renameNote("Diario/2026-08-19.md", "Altro/2026-08-19.md");
    await waitFor("la nota uscita dal diario", () => row("Altro/2026-08-19.md") !== null);
    expect(icon("Altro/2026-08-19.md")).toBeNull();
    await renameNote("Diario/Riunione.md", "Diario/2026-08-21.md");
    await waitFor("la nota rinominata", () => row("Diario/2026-08-21.md") !== null);
    expect(await calendar("Diario/2026-08-21.md")).toBe(true);
  });

  it("cambia col formato delle impostazioni; ciò che non lo tocca non ridisegna", async () => {
    const host = await start(["Diario/2026-08-19.md", "Diario/19-08-2026.md"]);
    await open("Diario");
    const before = row("Diario/2026-08-19.md")!;
    await host.module.api.setSetting("locale.first-day-of-week", "monday");
    await settle();
    expect(row("Diario/2026-08-19.md"), "il primo giorno della settimana non ridisegna").toBe(before);
    await host.module.api.setSetting("daily.format", "DD-MM-YYYY");
    await waitFor("il calendario passato all'altra nota", () => icon("Diario/19-08-2026.md") !== null);
    expect(await calendar("Diario/19-08-2026.md")).toBe(true);
    expect(icon("Diario/2026-08-19.md")).toBeNull();
  });

  it("fuori dal diario la regola si chiede una volta per cartella e mai per riga", async () => {
    const asked = { folders: 0, rows: 0 };
    vi.doMock("../state/dates", async (original) => {
      const real = await original<typeof import("../state/dates")>();
      const dailyDatesIn: typeof real.dailyDatesIn = (folder) => {
        asked.folders += 1;
        const read = real.dailyDatesIn(folder);
        return read && ((path) => {
          asked.rows += 1;
          return read(path);
        });
      };
      return { ...real, dailyDatesIn };
    });
    await start(["Diario/2026-08-19.md", ...Array.from({ length: 300 }, (_, i) => `Altro/Nota ${i}.md`)]);
    asked.folders = 0;
    asked.rows = 0;
    await open("Altro");
    expect(document.querySelectorAll('#file-list li[data-path^="Altro/"]').length).toBeGreaterThan(100);
    expect(asked.rows).toBe(0);
    expect(asked.folders).toBe(1);
    await open("Diario");
    expect(asked.rows).toBeGreaterThan(0);
    vi.doUnmock("../state/dates");
  });
});

describe("followNoteIcons", () => {
  it("chiuso il suo tempo di vita, l'albero non ascolta più", async () => {
    vi.resetModules();
    const language = new Set<() => void>();
    vi.doMock("../i18n/strings", async (original) => ({
      ...(await original<typeof import("../i18n/strings")>()),
      onLanguage: (listener: () => void) => {
        language.add(listener);
        return () => language.delete(listener);
      },
    }));
    const { followNoteIcons } = await import("./explorer-daily");
    const { emit } = await import("../state/store");
    const { Lifetime } = await import("../ui/lifetime");
    const tree = document.createElement("ul");
    // Una riga col calendario di una regola che non c'è più: va ridisegnata.
    tree.innerHTML = '<li><div class="tree-row note" data-daily data-path="Diario/2026-08-19.md"></div></li>';
    const redraw = vi.fn();
    const lifetime = new Lifetime();
    followNoteIcons(tree, lifetime, redraw);
    emit("dates");
    expect(redraw).toHaveBeenCalledTimes(1);
    emit("page-icons");
    expect(redraw).toHaveBeenCalledTimes(2);
    // Anche la lingua cambia la regola: la cartella di serie e i nomi dei mesi.
    for (const listener of language) listener();
    expect(redraw).toHaveBeenCalledTimes(3);
    lifetime.close();
    emit("dates");
    emit("page-icons");
    expect(language.size).toBe(0);
    vi.doUnmock("../i18n/strings");
    expect(redraw).toHaveBeenCalledTimes(3);
  });
});
