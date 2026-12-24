// L'elenco dei workspace è lavoro della persona: ciò che non si è letto non si copre.
import { beforeEach, describe, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({
  disk: new Map<string, unknown>(),
  read: async (_vault: string): Promise<void> => {},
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
  root = `/w${(count += 1)}`;
  state.vaultRoot = root;
  host.disk.set(root, saved("Sera"));
});

describe("un elenco non letto", () => {
  it("non si copre: salvare non passa, e dopo una lettura riuscita si aggiunge", async () => {
    host.read = async () => { throw new Error("disco"); };
    expect((await loadWorkspaces()).kind).toBe("failed");
    expect(saveWorkspace("Mattina", assetto("b.md"), [], null)).toBeNull();
    await settle();
    expect(host.writes).toEqual([]);
    host.read = async () => {};
    await loadWorkspaces();
    expect(saveWorkspace("Mattina", assetto("b.md"), [], null)).not.toBeNull();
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
    renameInWorkspaces("a.md", "z.md");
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
  expect(updateWorkspace("Sera", assetto("c.md"), [], null)).toBeNull();
  expect(renameWorkspace("Sera", "Notte")).toBe(false);
  expect(deleteWorkspace("Sera")).toBe(false);
  expect(saveWorkspace("Nuovo", assetto("c.md"), [], null)).toBeNull();
  await settle();
  expect(host.writes).toEqual([]);
  await loadWorkspaces();
  expect(workspaceLoadSnapshot()).toMatchObject({ kind: "ok", store: { workspaces: [{ name: "Suo" }] } });
});
