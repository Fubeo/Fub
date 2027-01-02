// @vitest-environment happy-dom
//
// Cartelle, spazi e allegati nell'albero, sulla shell vera contro l'host finto.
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

const press = (target: Element, key: string, init: KeyboardEventInit = {}): void => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
};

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

describe("le cartelle", () => {
  it("Ctrl-V su una cartella vuota incolla dentro, non accanto", async () => {
    const host = await start();
    await host.module.api.invokeCommand("folder.create", { path: "Vuota" });
    await quiet();
    press(row("Benvenuto.md").parentElement!, "c", { ctrlKey: true });
    press(row("Vuota").parentElement!, "v", { ctrlKey: true });
    await quiet();
    expect((await host.module.api.readDocument("Vuota/Benvenuto.md")).text).toBe("# Benvenuto\n");
  });

  it("un «Annulla» che non riesce dice di quale cartella parla", async () => {
    const host = await start();
    const { notifyMoved, trashFolderWithConfirm } = await import("./explorer-entries");
    const invoke = host.module.api.invokeCommand.bind(host.module.api);
    const undo = { label: "Rimetti", steps: [{ kind: "command" as const, command: "folder.rename", args: { folder: "Nuova", to: "v1.2" } }] };
    vi.spyOn(host.module.api, "invokeCommand").mockImplementation(async (id, ...rest) => {
      if (id === "vault.undo") throw new Error("il disco è pieno");
      if (id === "folder.trash") return { notify: "Nel cestino", effect: { kind: "done" }, undo, partial: null };
      return invoke(id, ...rest);
    });
    const undoOf = (said: string) => [...document.querySelectorAll(".toast")].find((each) => each.textContent?.includes(said))!
      .querySelector<HTMLElement>(".toast-action")!.click();
    const trashed = trashFolderWithConfirm("Archivio/v1.2");
    await quiet();
    document.querySelector<HTMLElement>('.kit-dialog [data-action="confirm"]')!.click();
    await trashed;
    await quiet();
    undoOf("Nel cestino");
    await quiet();
    expect(toasts()).toContain("Il ripristino di «v1.2» non è riuscito: il disco è pieno");
    notifyMoved({ notify: "Spostata", effect: { kind: "done" }, undo, partial: null }, "", undefined, "v2.0");
    undoOf("Spostata");
    await quiet();
    expect(toasts()).toContain("Il ripristino di «v2.0» non è riuscito: il disco è pieno");
  });

  it("lo spazio aperto segue la sua cartella che cambia nome", async () => {
    const host = await start();
    const { state } = await import("../state/store");
    const { addSpace } = await import("./explorer-spaces");
    addSpace("Progetti");
    await quiet();
    expect(state.meta.spaces).toEqual(["Progetti"]);
    // Il kernel annuncia le note spostate prima di rispondere al comando:
    // l'albero si ridisegna con la cartella vecchia già sparita.
    const real = host.module.api.invokeCommand;
    vi.spyOn(host.module.api, "invokeCommand").mockImplementation((async (id: string, ...rest: [never]) => {
      const outcome = await real(id, ...rest);
      if (id === "folder.rename") await quiet();
      return outcome;
    }) as typeof real);
    const { renameFolderTo } = await import("./explorer-entries");
    await renameFolderTo("Progetti", "Lavori", "Lavori");
    await quiet();
    expect(state.meta.spaces).toEqual(["Lavori"]);
    expect(state.activeSpace).toBe("Lavori");
    expect(row("Lavori/Banco.md")).not.toBeNull();
  });

  it("un file che non è una nota, rinominato, fa rileggere l'organizzazione", async () => {
    const host = await start({ ...FILES, "foto.png": "x" });
    const before = host.calls.length;
    host.emit({ type: "entry_renamed", from: "foto.png", to: "mare.png", kind: "asset" } as never);
    await quiet();
    const asked = host.calls.slice(before).filter((call) => call.gate === "queryIndex" && (call.args[0] as { kind?: string }).kind === "organization");
    expect(asked.length).toBeGreaterThan(0);
  });
});

describe("«Cerca nella cartella» e «Sposta in…»", () => {
  it("una cartella con le virgolette o una barra rovescia nel nome si cerca col suo nome", async () => {
    await start();
    const { searchInFolder } = await import("./explorer-entries");
    const { parseSearch } = await import("../rules/search-syntax");
    const folder = 'Casa "al mare" \\ foto';
    searchInFolder(folder);
    const written = document.querySelector<HTMLInputElement>("#search-input")!.value;
    expect(parseSearch(written)).toEqual({
      ok: { any: [{ all: [{ negated: false, predicate: { kind: "folder", path: folder, descendants: true } }] }] },
    });
  });

  it("se le cartelle non si leggono lo dice, e la scelta multipla resta", async () => {
    const host = await start();
    const { pickMoveFolders } = await import("./explorer-rows");
    const real = host.module.api.queryIndex;
    vi.spyOn(host.module.api, "queryIndex").mockImplementation((async (query, vault) => {
      if (query.kind === "folders") throw { kind: "io", message: "disco staccato" };
      return real(query, vault);
    }) as typeof real);
    expect(await pickMoveFolders(["Benvenuto.md", "Altra.md"])).toBe(false);
    expect(toasts()).toContain("disco staccato");
  });
});

describe("il filtro e lo spazio", () => {
  it("cambiando spazio l'elenco filtrato si richiede", async () => {
    await start();
    const { addSpace, selectSpace } = await import("./explorer-spaces");
    addSpace("Progetti");
    await quiet();
    selectSpace(null);
    await quiet();
    document.getElementById("explorer-filter-toggle")!.click();
    const input = document.querySelector<HTMLInputElement>(".explorer-filter input")!;
    input.value = "Altra";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const found = (): string[] => [...document.querySelectorAll<HTMLElement>(".search-results .search-result[data-path]")].map((each) => each.dataset.path!);
    await vi.waitFor(() => expect(new Set(found())).toEqual(new Set(["Altra.md", "Progetti/Altra.md"])));
    selectSpace("Progetti");
    await vi.waitFor(() => expect(new Set(found())).toEqual(new Set(["Progetti/Altra.md"])));
  });
});

describe("il velo dell'albero", () => {
  it("c'è anche in un vault senza note", async () => {
    await start({ "foto.png": "x", "mare.png": "x" });
    expect(row("foto.png")).not.toBeNull();
    expect(document.querySelector("#file-list .tree-veil, .tree-veil")).not.toBeNull();
  });
});

describe("gli allegati", () => {
  it("accanto a una nota della radice mostrano il vault intero, senza dire che mancano", async () => {
    const host = await start();
    const real = host.module.api.queryIndex;
    vi.spyOn(host.module.api, "queryIndex").mockImplementation((async (query, vault) => query.kind === "settings"
      ? { kind: "settings", value: [{ spec: { key: "files.attachment-folder", scope: "vault" }, value: "./", source: "vault" }] } as never
      : real(query, vault)) as typeof real);
    const { state } = await import("../state/store");
    const { openDocument } = await import("../state/document-controller");
    const { addSpace } = await import("./explorer-spaces");
    addSpace("Progetti");
    await openDocument("Benvenuto.md");
    await quiet();
    const { allCommands } = await import("../ui/commands");
    await allCommands().find((entry) => entry.id === "shell.explorer.reveal_attachments")!.run!();
    await quiet();
    expect(state.activeSpace).toBeNull();
    expect(row("Benvenuto.md")).not.toBeNull();
    expect(toasts()).not.toContain("allegati");
  });
});

describe("«Apri accanto»", () => {
  it("la prima volta sceglie il riquadro usato per ultimo", async () => {
    await start();
    const { openDocument, openDocumentAside } = await import("../state/document-controller");
    const { focusPane, layout, split } = await import("../state/layout");
    await openDocument("Benvenuto.md");
    const main = layout.focus;
    const second = split(main, "row")!;
    const third = split(second, "row")!;
    focusPane(third);
    focusPane(main);
    await openDocumentAside("Altra.md");
    await quiet();
    expect(layout.focus).toBe(third);
  });
});
