// @vitest-environment happy-dom
//
// Lasciar cadere nell'albero, sulla shell vera contro l'host finto: più note
// insieme, e i file che arrivano da fuori.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "../host/fake";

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

const FILES: Record<string, string> = {
  "Benvenuto.md": "# Benvenuto\n",
  "Altra.md": "# Altra\n",
  "Guida/Sintassi.md": "# Sintassi\n",
  "Progetti/Banco.md": "# Banco\n",
  "Progetti/Altra.md": "# Altra, di Progetti\n",
};

async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

async function quiet(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await settle();
}

async function start(files: Record<string, string> = FILES): Promise<FakeHost> {
  vi.resetModules();
  const host: FakeHost = createFakeHost({
    file: files,
  });
  box.host = host;
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
  const main = await import("../main");
  activeStop = await main.startup;
  await quiet();
  return host;
}

const row = (path: string) => document.querySelector<HTMLElement>(`#file-list li[data-path="${CSS.escape(path)}"] > .tree-row`)!;

const toasts = (): string => [...document.querySelectorAll(".toast")].map((each) => each.textContent ?? "").join("\n");

/// I comandi `id` partiti, coi loro argomenti.
const sent = (host: FakeHost, id: string) => host.calls
  .filter((call) => call.gate === "invokeCommand" && call.args[0] === id)
  .map((call) => call.args[1]);

beforeEach(() => {
  activeStop?.();
  activeStop = null;
  document.body.innerHTML = "";
  localStorage.clear();
});

afterEach(() => {
  activeStop?.();
  activeStop = null;
  document.querySelector(".context-menu")?.remove();
  vi.restoreAllMocks();
});

describe("più note spostate insieme", () => {
  it("chi è già nella cartella non si conta fra le rimaste né fra le spostate", async () => {
    const host = await start();
    const sessions = await import("../state/document-session");
    // «Progetti/Altra.md» è aperta: «Altra.md» non può prenderne il posto.
    await sessions.documentSessions.read("Progetti/Altra.md");
    await (await import("./explorer-drag")).moveNotesInto(["Benvenuto.md", "Altra.md", "Progetti/Banco.md"], "Progetti");
    await quiet();
    expect(toasts()).toContain("1 note su 2 spostate in Progetti");
    expect(sent(host, "note.move")).toHaveLength(1);
  });

  it("una nota col posto preso da un documento aperto resta, e l'avviso lo dice", async () => {
    const host = await start();
    const sessions = await import("../state/document-session");
    await sessions.documentSessions.read("Altra.md");
    await sessions.documentSessions.read("Progetti/Altra.md");
    const [root, there] = [sessions.documentSessions.get("Altra.md"), sessions.documentSessions.get("Progetti/Altra.md")];
    await (await import("./explorer-drag")).moveNotesInto(["Benvenuto.md", "Altra.md"], "Progetti");
    await quiet();
    expect(JSON.stringify(sent(host, "note.move"))).not.toContain("Altra.md");
    expect(toasts()).toContain("Altra.md: la destinazione è già aperta");
    expect(sessions.documentSessions.get("Altra.md")).toBe(root);
    expect(sessions.documentSessions.get("Progetti/Altra.md")).toBe(there);
  });

  it("se sono già tutte lì non parte niente e non si dice niente", async () => {
    const host = await start();
    await (await import("./explorer-drag")).moveNotesInto(["Progetti/Banco.md", "Progetti/Altra.md"], "Progetti");
    await quiet();
    expect(sent(host, "note.move")).toEqual([]);
    expect(toasts()).toBe("");
  });

  it("con qualche nota rimasta, l'avviso dice anche i collegamenti da guardare", async () => {
    const host = await start();
    const sessions = await import("../state/document-session");
    await sessions.documentSessions.read("Progetti/Altra.md");
    const real = host.module.api.invokeCommand;
    vi.spyOn(host.module.api, "invokeCommand").mockImplementation((async (id: string, ...rest: [never]) => {
      const outcome = await real(id, ...rest);
      return id === "note.move" ? { ...outcome, effect: { kind: "custom", ns: "fub.notes.moved", payload: { links: ["Indice.md"] } } } : outcome;
    }) as typeof real);
    await (await import("./explorer-drag")).moveNotesInto(["Benvenuto.md", "Altra.md"], "Progetti");
    await quiet();
    expect(toasts()).toContain("1 note su 2 spostate in Progetti");
    expect(toasts()).toContain("Collegamenti da guardare: Indice.md");
  });
});

/// Un trascinamento di file del sistema: `items` si possono far attendere.
function outside(type: string, target: Element, files: File[], entries?: unknown[]): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      types: ["Files"],
      files,
      items: entries?.map((entry, i) => ({ kind: "file", webkitGetAsEntry: () => entry, getAsFile: () => files[i] ?? null })) ?? [],
      dropEffect: "none",
    },
  });
  target.dispatchEvent(event);
  return event;
}

describe("i file trascinati da fuori", () => {
  it("la sosta su una cartella chiusa la apre, anche se il puntatore continua a dirlo", async () => {
    await start();
    const { state } = await import("../state/store");
    for (let i = 0; i < 10 && !state.expanded.has("Guida"); i += 1) {
      outside("dragover", row("Guida"), []);
      await new Promise((done) => setTimeout(done, 100));
    }
    expect([...state.expanded]).toEqual(["Guida"]);
  });

  it("passando da una cartella chiusa a una aperta, quella chiusa non si apre più", async () => {
    await start();
    const { state } = await import("../state/store");
    const { hoverOpening } = await import("./explorer-hover");
    state.expanded.add("Progetti");
    outside("dragover", row("Guida"), []);
    expect(hoverOpening("Guida")).toBe(true);
    outside("dragover", row("Progetti"), []);
    expect(hoverOpening("Guida")).toBe(false);
  });

  it("se il vault cambia mentre si leggono, non entrano in quello nuovo", async () => {
    const host = await start();
    const file = new File(["x"], "foto.png");
    let read = (): void => {};
    const slow = { name: "foto.png", isFile: true, file: (done: (file: File) => void) => { read = () => done(file); } };
    outside("drop", row("Guida"), [file], [slow]);
    await quiet();
    const { enterVaultVisit, leaveVaultVisit } = await import("../state/store");
    leaveVaultVisit();
    enterVaultVisit("/altro");
    read();
    await quiet();
    expect(host.calls.filter((call) => call.gate === "resourceWrite")).toEqual([]);
    expect(toasts()).toContain("Intanto si è aperto un altro vault");
  });

  it("mentre si lascia il vault, o con l'albero ancora di quello di prima, non entrano", async () => {
    const host = await start();
    const { enterVaultVisit, leaveVaultVisit } = await import("../state/store");
    leaveVaultVisit();
    outside("drop", row("Guida"), [new File(["x"], "foto.png")]);
    await quiet();
    expect(toasts()).toContain("Intanto si è aperto un altro vault");
    enterVaultVisit("/altro");
    outside("drop", row("Guida"), [new File(["x"], "foto.png")]);
    await quiet();
    expect(host.calls.filter((call) => call.gate === "resourceWrite")).toEqual([]);
  });

  it("nello stesso vault entrano", async () => {
    const host = await start();
    outside("drop", row("Guida"), [new File(["x"], "foto.png")]);
    await quiet();
    expect(host.calls.filter((call) => call.gate === "resourceWrite").map((call) => call.args[0])).toEqual(["Guida/foto.png"]);
  });

  it("col selettore dei file aperto, un altro vault non riceve la scelta", async () => {
    const host = await start();
    let input: HTMLInputElement | null = null;
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) { input = this; });
    (await import("./explorer-drag")).pickImport("Guida", false);
    Object.defineProperty(input!, "files", { value: [new File(["x"], "foto.png")] });
    const { enterVaultVisit, leaveVaultVisit } = await import("../state/store");
    leaveVaultVisit();
    enterVaultVisit("/altro");
    input!.dispatchEvent(new Event("change"));
    await quiet();
    expect(host.calls.filter((call) => call.gate === "resourceWrite")).toEqual([]);
    expect(toasts()).toContain("Intanto si è aperto un altro vault");
  });

  it("se nessuno si può leggere, si dice", async () => {
    await start();
    const broken = { name: "foto.png", isFile: true, file: (_done: unknown, failed: (error: Error) => void) => failed(new Error("no")) };
    outside("drop", row("Guida"), [], [broken]);
    await quiet();
    expect(toasts()).toContain("foto.png");
  });
});
