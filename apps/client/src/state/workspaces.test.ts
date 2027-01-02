// L'elenco dei workspace è lavoro della persona: ciò che non si è letto non si copre.
import { beforeEach, describe, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({
  disk: new Map<string, unknown>(),
  read: async (_vault: string): Promise<void> => {},
  write: async (_vault: string): Promise<void> => {},
  writes: [] as string[],
}));
vi.mock("../host/ipc", () => ({
  api: {
    viewState: async (_key: string, vault: string) => {
      await host.read(vault);
      return host.disk.get(vault) ?? null;
    },
    setViewState: async (_key: string, value: unknown, vault: string) => {
      host.writes.push(vault);
      await host.write(vault);
      host.disk.set(vault, structuredClone(value));
    },
  },
}));
vi.mock("../host/query", () => ({ existingDocuments: async () => new Set<string>() }));

import { defaultLayout, openIn } from "./layout";
import { state } from "./store";
import {
  deleteWorkspace, loadWorkspaces, renameInWorkspaces, renameWorkspace, saveWorkspace, updateWorkspace,
  workspaceLoadSnapshot, type WorkspaceStoreV1,
} from "./workspaces";

let count = 0;
let root = "";
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
function assetto(doc: string) {
  const live = defaultLayout();
  openIn("main", doc, live);
  return live;
}
const saved = (name: string, doc = "a.md"): WorkspaceStoreV1 =>
  ({ v: 1, workspaces: [{ id: name, name, layout: assetto(doc), expanded: [], activeSpace: null, created: 1, updated: 1 }] }) as unknown as WorkspaceStoreV1;
const names = (vault = root) => (host.disk.get(vault) as WorkspaceStoreV1).workspaces.map((w) => w.name);

beforeEach(() => {
  host.disk.clear();
  host.writes.length = 0;
  host.read = async () => {};
  host.write = async () => {};
  root = `/w${(count += 1)}`;
  state.vaultRoot = root;
  host.disk.set(root, saved("Sera"));
});

describe("un elenco non letto", () => {
  it("non si copre: salvare non passa, e dopo una lettura riuscita si aggiunge", async () => {
    host.read = async () => { throw new Error("disco"); };
    expect((await loadWorkspaces()).kind).toBe("failed");
    expect(await saveWorkspace("Mattina", assetto("b.md"), [], null)).toBeNull();
    await settle();
    expect(host.writes).toEqual([]);
    host.read = async () => {};
    await loadWorkspaces();
    expect(await saveWorkspace("Mattina", assetto("b.md"), [], null)).not.toBeNull();
    await settle();
    expect(names()).toEqual(expect.arrayContaining(["Sera", "Mattina"]));
  });

  it("una rilettura fallita dello stesso vault tiene ciò che si sapeva", async () => {
    await loadWorkspaces();
    host.read = async () => { throw new Error("disco"); };
    expect((await loadWorkspaces()).kind).toBe("ok");
  });

  it("una nota rinominata intanto si segue alla lettura dopo", async () => {
    host.read = async () => { throw new Error("disco"); };
    await loadWorkspaces();
    void renameInWorkspaces("a.md", "z.md");
    host.read = async () => {};
    await loadWorkspaces();
    await settle();
    expect(JSON.stringify(host.disk.get(root))).toContain("z.md");
  });
});

it("l'elenco del vault di prima non si scrive in quello aperto dopo", async () => {
  await loadWorkspaces();
  const other = `${root}-altro`;
  host.disk.set(other, saved("Suo"));
  state.vaultRoot = other;
  expect(await updateWorkspace("Sera", assetto("c.md"), [], null)).toBeNull();
  expect(await renameWorkspace("Sera", "Notte")).toBe(false);
  expect(await deleteWorkspace("Sera")).toBe(false);
  await settle();
  expect(host.writes).toEqual([]);
  // Uno nuovo si aggiunge a ciò che il vault aperto ha sul disco.
  expect(await saveWorkspace("Nuovo", assetto("c.md"), [], null)).not.toBeNull();
  await settle();
  expect(names(root)).toEqual(["Sera"]);
  expect(names(other)).toEqual(["Suo", "Nuovo"]);
});

describe("l'autorità è il disco", () => {
  it("salvare non copre ciò che un'altra finestra ha scritto dopo l'ultima lettura", async () => {
    await loadWorkspaces();
    host.disk.set(root, { ...saved("Sera"), workspaces: [...saved("Sera").workspaces, ...saved("Fuori").workspaces] });
    expect(await saveWorkspace("Mattina", assetto("b.md"), [], null)).not.toBeNull();
    await settle();
    expect(names()).toEqual(["Sera", "Fuori", "Mattina"]);
  });

  it("una scrittura che non riesce non dice «salvato», e l'elenco che si vede resta quello di prima", async () => {
    await loadWorkspaces();
    host.write = async () => { throw new Error("disco pieno"); };
    expect(await saveWorkspace("Mattina", assetto("b.md"), [], null)).toBeNull();
    expect(await deleteWorkspace("Sera")).toBe(false);
    expect(workspaceLoadSnapshot()).toMatchObject({ kind: "ok", store: { workspaces: [{ name: "Sera" }] } });
  });

  it("due salvataggi di fila restano tutti e due", async () => {
    await loadWorkspaces();
    await Promise.all([saveWorkspace("Uno", assetto("b.md"), [], null), saveWorkspace("Due", assetto("c.md"), [], null)]);
    await settle();
    expect(names()).toEqual(["Sera", "Uno", "Due"]);
  });

  it("un salvataggio chiesto in un vault va nel suo, anche se intanto se ne apre un altro", async () => {
    await loadWorkspaces();
    const first = root;
    const other = `${root}-altro`;
    host.disk.set(other, saved("Suo"));
    const saving = saveWorkspace("Mattina", assetto("b.md"), [], null);
    state.vaultRoot = other;
    await loadWorkspaces();
    expect(await saving).not.toBeNull();
    await settle();
    expect(names(first)).toEqual(["Sera", "Mattina"]);
    expect(names(other)).toEqual(["Suo"]);
    expect(workspaceLoadSnapshot()).toMatchObject({ kind: "ok", store: { workspaces: [{ name: "Suo" }] } });
  });

  it("una rinomina che non si è potuta scrivere arriva con la scrittura dopo", async () => {
    await loadWorkspaces();
    host.write = async () => { throw new Error("disco pieno"); };
    await renameInWorkspaces("a.md", "z.md");
    await settle();
    host.write = async () => {};
    host.disk.set(root, saved("Sera"));
    await saveWorkspace("Mattina", assetto("b.md"), [], null);
    await settle();
    expect(JSON.stringify((host.disk.get(root) as WorkspaceStoreV1).workspaces[0])).toContain("z.md");
  });
});
