// @vitest-environment happy-dom
//
// **Un gesto dell'albero a cavallo di due vault**, sulla shell vera contro l'host
// finto: chi comincia nel vault di prima e finisce quando la finestra ne ha
// aperto un altro non cambia niente di quello nuovo.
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

/// La finestra passa a `/altro`; con `drawn` anche l'albero è già il suo.
async function openAnother(drawn: boolean): Promise<void> {
  const { emit, enterVaultVisit, leaveVaultVisit, state } = await import("../state/store");
  leaveVaultVisit();
  enterVaultVisit("/altro");
  state.expanded = new Set();
  if (!drawn) return;
  emit("documents");
  await quiet();
}

/// Il comando `id` resta senza risposta finché non lo si lascia andare.
function hold(host: FakeHost, id: string): () => void {
  let release = (): void => {};
  const gate = new Promise<void>((done) => { release = done; });
  const real = host.module.api.invokeCommand;
  vi.spyOn(host.module.api, "invokeCommand").mockImplementation((async (...args: Parameters<typeof real>) => {
    const outcome = await real(...args);
    if (args[0] === id) await gate;
    return outcome;
  }) as typeof real);
  return release;
}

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

describe("un gesto finito quando il vault aperto è un altro non ne apre le cartelle", () => {
  const gestures: [string, string, () => Promise<unknown>][] = [
    ["una nota spostata", "note.rename", async () => (await import("./explorer-drag")).moveNotesInto(["Benvenuto.md"], "Progetti")],
    ["più note spostate", "note.move", async () => (await import("./explorer-drag")).moveNotesInto(["Benvenuto.md", "Altra.md"], "Progetti")],
    ["una cartella spostata", "folder.rename", async () => (await import("./explorer-entries")).moveFolderInto("Guida", "Progetti")],
    ["una nota che diventa cartella", "note.rename", async () => (await import("./explorer-entries")).convertToFolder("Benvenuto.md")],
  ];
  for (const [name, command, gesture] of gestures) {
    it(name, async () => {
      const host = await start();
      const { state } = await import("../state/store");
      const release = hold(host, command);
      const going = gesture();
      await quiet();
      expect(host.calls.some((call) => call.gate === "invokeCommand" && call.args[0] === command)).toBe(true);
      await openAnother(true);
      // Aperta nel vault nuovo, col nome di una che il gesto ha spostato.
      state.expanded.add("Guida");
      release();
      await going;
      await quiet();
      expect([...state.expanded]).toEqual(["Guida"]);
    });
  }

  it("nello stesso vault la cartella d'arrivo si apre", async () => {
    await start();
    const { state } = await import("../state/store");
    await (await import("./explorer-drag")).moveNotesInto(["Benvenuto.md"], "Guida");
    expect([...state.expanded]).toEqual(["Guida"]);
  });
});

describe("le righe del vault di prima non scrivono l'organizzazione di quello nuovo", () => {
  const written = (host: FakeHost, gate: string) => host.calls.filter((call) => call.gate === gate).map((call) => call.args);

  it("il menu di una riga", async () => {
    await start();
    const menu = () => document.querySelector(".context-menu");
    const press = () => row("Benvenuto.md").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    await openAnother(false);
    press();
    await quiet();
    expect(menu()).toBeNull();
    (await import("../state/store")).emit("documents");
    await quiet();
    press();
    await quiet();
    expect(menu(), "l'albero è del vault aperto").not.toBeNull();
  });

  it("appuntare", async () => {
    const host = await start();
    const { togglePin } = await import("./explorer-spaces");
    await openAnother(false);
    togglePin("Benvenuto.md");
    await quiet();
    expect(written(host, "setPinned")).toEqual([]);
    (await import("../state/store")).emit("documents");
    await quiet();
    togglePin("Benvenuto.md");
    await quiet();
    expect(written(host, "setPinned"), "l'albero è del vault aperto").toEqual([["Benvenuto.md", true]]);
  });

  it("riordinare", async () => {
    const host = await start();
    const { applyReorder } = await import("./explorer");
    await openAnother(false);
    applyReorder("", "Benvenuto.md", "Altra.md", true);
    await quiet();
    expect(written(host, "setOrder")).toEqual([]);
  });

  it("l'icona scelta quando il vault è già un altro", async () => {
    const host = await start();
    const { chooseIcon } = await import("./explorer-spaces");
    const at = new MouseEvent("click");
    chooseIcon(at, "Benvenuto.md");
    await openAnother(true);
    expect(row("Benvenuto.md")).not.toBeNull();
    document.querySelector<HTMLElement>("#icon-picker [data-icon]")!.click();
    await quiet();
    expect(written(host, "setIcon")).toEqual([]);
    chooseIcon(at, "Benvenuto.md");
    document.querySelector<HTMLElement>("#icon-picker [data-icon]")!.click();
    await quiet();
    expect(written(host, "setIcon")).toHaveLength(1);
  });
});

describe("un gesto del vault di prima non sposta i file di quello nuovo", () => {
  const MOVING = ["note.rename", "note.move", "folder.rename", "folder.trash", "note.folder_page", "folder.create"];
  const moved = (host: FakeHost) => host.calls
    .filter((call) => call.gate === "invokeCommand" && MOVING.includes(call.args[0] as string))
    .map((call) => call.args[0]);
  const gestures: [string, () => Promise<unknown>][] = [
    ["una nota trascinata", async () => (await import("./explorer-drag")).moveNotesInto(["Benvenuto.md"], "Guida")],
    ["più note trascinate", async () => (await import("./explorer-drag")).moveNotesInto(["Benvenuto.md", "Altra.md"], "Guida")],
    ["una cartella trascinata", async () => (await import("./explorer-entries")).moveFolderInto("Guida", "Progetti")],
    ["una nota rinominata", async () => (await import("./explorer-entries")).renameDoc("Benvenuto.md", "Nuova")],
    ["una nota che diventa cartella", async () => (await import("./explorer-entries")).convertToFolder("Benvenuto.md")],
  ];

  for (const [name, gesture] of gestures) {
    it(`${name}: le righe sono ancora quelle di prima`, async () => {
      const host = await start();
      await openAnother(false);
      await gesture();
      expect(moved(host)).toEqual([]);
    });

    it(`${name}: il vault cambia mentre il testo si mette in salvo`, async () => {
      const host = await start();
      const sessions = await import("../state/document-session");
      let saved = (): void => {};
      vi.spyOn(sessions.documentSessions, "flushPendingSave")
        .mockReturnValueOnce(new Promise((done) => { saved = () => done([]); }));
      const going = gesture();
      await quiet();
      await openAnother(true);
      saved();
      await going;
      expect(moved(host)).toEqual([]);
      expect(document.querySelector("#file-list input"), "nessun campo si riapre").toBeNull();
    });
  }

  it("cartelle e note insieme: dopo la cartella il vault è un altro, le note restano", async () => {
    const host = await start();
    const { moveGroupInto } = await import("./explorer-drag");
    const release = hold(host, "folder.rename");
    const going = moveGroupInto({ path: "Guida", kind: "folder", parent: "", group: ["Guida", "Benvenuto.md"] } as never, "Progetti");
    await quiet();
    await openAnother(true);
    release();
    await going;
    expect(moved(host)).toEqual(["folder.rename"]);
  });

  it("una cartella nel cestino: la conferma arriva dopo il cambio", async () => {
    const host = await start();
    const dialog = await import("../platform/confirm");
    let yes = (): void => {};
    vi.spyOn(dialog, "confirm").mockReturnValueOnce(new Promise((done) => { yes = () => done(true); }));
    const { trashFolderWithConfirm } = await import("./explorer-entries");
    const going = trashFolderWithConfirm("Guida");
    await quiet();
    expect(dialog.confirm).toHaveBeenCalled();
    await openAnother(true);
    yes();
    await going;
    expect(moved(host)).toEqual([]);
  });

  it("più file incollati: vanno tutti nel vault del gesto", async () => {
    const host = await start();
    const { copyEntries, pasteEntries } = await import("./explorer-entries");
    copyEntries(["Benvenuto.md", "Altra.md"]);
    const release = hold(host, "note.duplicate");
    const going = pasteEntries("Guida");
    await quiet();
    await openAnother(true);
    release();
    await going;
    expect(host.calls.filter((call) => call.gate === "invokeCommand" && call.args[0] === "note.duplicate").map((call) => call.args[3]))
      .toEqual(["/vault", "/vault"]);
  });

  for (const name of ["duplica", "incolla"] as const) {
    const copies = (host: Awaited<ReturnType<typeof start>>) =>
      host.calls.filter((call) => call.gate === "invokeCommand" && call.args[0] === "note.duplicate").length;
    const gesture = async (): Promise<void> => {
      const { copyEntries, duplicateEntry, pasteEntries } = await import("./explorer-entries");
      if (name === "duplica") return duplicateEntry("Benvenuto.md");
      copyEntries(["Benvenuto.md"]);
      return pasteEntries("Guida");
    };

    it(`${name}: la copia nasce dopo che il testo è in salvo`, async () => {
      const host = await start();
      const sessions = await import("../state/document-session");
      let saved = (): void => {};
      vi.spyOn(sessions.documentSessions, "flushPendingSave")
        .mockReturnValueOnce(new Promise((done) => { saved = () => done([]); }));
      const going = gesture();
      await quiet();
      expect(copies(host)).toBe(0);
      saved();
      await going;
      expect(copies(host)).toBe(1);
    });

    it(`${name}: un file che non si salva non si copia, un altro non lo ferma`, async () => {
      const host = await start();
      const sessions = await import("../state/document-session");
      const flush = vi.spyOn(sessions.documentSessions, "flushPendingSave");
      flush.mockResolvedValueOnce(["Benvenuto.md"]);
      await gesture();
      expect(copies(host)).toBe(0);
      flush.mockResolvedValueOnce(["Altra.md"]);
      await gesture();
      expect(copies(host)).toBe(1);
    });
  }

  it("una nota nuova: il tipo è scelto dopo il cambio", async () => {
    const host = await start();
    const types = await import("../state/note-types");
    vi.spyOn(types, "listNoteTypes").mockResolvedValue({ types: [{ name: "Riunione" }] } as never);
    const { newNoteInActiveSpace } = await import("../state/new-note");
    let pick = (): void => {};
    const choose = vi.fn(() => new Promise<null>((done) => { pick = () => done(null); }));
    const going = newNoteInActiveSpace({ folder: "Guida", choose });
    await quiet();
    expect(choose).toHaveBeenCalled();
    await openAnother(true);
    pick();
    await going;
    expect(host.calls.filter((call) => call.gate === "invokeCommand" && call.args[0] === "note.create")).toEqual([]);
  });

  it("una nota nuova: il vault cambia mentre nasce, e non si apre in quello nuovo", async () => {
    const host = await start();
    const release = hold(host, "note.create");
    const { newNoteInActiveSpace } = await import("../state/new-note");
    const beforeOpen = vi.fn();
    const going = newNoteInActiveSpace({ folder: "Guida", beforeOpen });
    await quiet();
    await openAnother(true);
    release();
    await going;
    expect(beforeOpen).not.toHaveBeenCalled();
  });

  it("la cartella scelta, o il suo nome, arriva dopo il cambio", async () => {
    const host = await start();
    const dialogs = await import("../ui/dialogs");
    const { groupIntoNewFolder, pickMoveFolders } = await import("./explorer-rows");
    let pick = (): void => {};
    vi.spyOn(dialogs, "pickFromList").mockReturnValueOnce(new Promise((done) => { pick = () => done("Guida" as never); }));
    let name = (): void => {};
    vi.spyOn(dialogs, "promptText").mockReturnValueOnce(new Promise((done) => { name = () => done("Raccolta"); }));
    const going = [pickMoveFolders(["Benvenuto.md"]), groupIntoNewFolder(["Altra.md"])];
    await quiet();
    expect(dialogs.pickFromList).toHaveBeenCalled();
    expect(dialogs.promptText).toHaveBeenCalled();
    await openAnother(true);
    pick();
    name();
    await Promise.all(going);
    expect(moved(host)).toEqual([]);
  });
});

describe("le preferenze del vault e lo spazio tolto", () => {
  it("al cambio di vault rilegge files.tree-show-annotations e mostra le annotazioni del PDF", async () => {
    const host = await start({ ...FILES, "Doc.pdf": "%PDF", "Doc.pdf.fubann": "{}" });
    expect(row("Doc.pdf")).not.toBeNull();
    expect(row("Doc.pdf.fubann")).toBeNull();
    const real = host.module.api.queryIndex;
    vi.spyOn(host.module.api, "queryIndex").mockImplementation((async (query, vault) => {
      if (query.kind === "settings") {
        const on = vault === "/altro";
        return {
          kind: "settings",
          value: [{ spec: { key: "files.tree-show-annotations", scope: "vault" }, value: on, source: on ? "vault" : "default" }],
        } as never;
      }
      return real(query, vault);
    }) as typeof real);
    await openAnother(true);
    (await import("../state/store")).emit("vault", "/altro");
    await quiet();
    expect(row("Doc.pdf.fubann")).not.toBeNull();
  });

  it("al cambio di vault rilegge files.legacy-folder-pages per X/X.md", async () => {
    const host = await start({ ...FILES, "X/X.md": "# X\n" });
    const folder = () => document.querySelector<HTMLElement>('#file-list li[data-path="X"]');
    expect(folder()?.dataset.page).toBeUndefined();
    const real = host.module.api.queryIndex;
    vi.spyOn(host.module.api, "queryIndex").mockImplementation((async (query, vault) => {
      if (query.kind === "settings") {
        const on = vault === "/altro";
        return {
          kind: "settings",
          value: [{ spec: { key: "files.legacy-folder-pages", scope: "vault" }, value: on, source: on ? "vault" : "default" }],
        } as never;
      }
      return real(query, vault);
    }) as typeof real);
    await openAnother(true);
    (await import("../state/store")).emit("vault", "/altro");
    await quiet();
    expect(folder()?.dataset.page).toBe("X/X.md");
  });

  it("se lo spazio selezionato sparisce su organization, ricarica la radice una sola volta", async () => {
    const host = await start();
    const { emit, state } = await import("../state/store");
    state.meta.spaces = ["Progetti"];
    state.activeSpace = "Progetti";
    emit("documents");
    await quiet();
    expect(row("Progetti/Banco.md")).not.toBeNull();
    expect(row("Benvenuto.md")).toBeNull();

    const before = host.calls.length;
    state.meta.spaces = [];
    emit("organization");
    await quiet();

    const folderQueries = () => host.calls
      .slice(before)
      .filter((call) => call.gate === "queryIndex" && (call.args[0] as { kind?: string }).kind === "folders");
    expect(row("Benvenuto.md")).not.toBeNull();
    expect(row("Altra.md")).not.toBeNull();
    expect(folderQueries()).toHaveLength(1);

    emit("organization");
    await quiet();
    expect(folderQueries()).toHaveLength(1);
  });
});
