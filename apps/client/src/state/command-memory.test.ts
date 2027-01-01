import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({ fails: false, late: null as Promise<void> | null, saved: {} as Record<string, unknown> }));
vi.mock("../ui/notify", () => ({ notify: () => {} }));
vi.mock("../host/ipc", () => ({ api: {
  viewState: async (_key: string, vault = "") => {
    await disk.late;
    if (disk.fails) throw new Error("illeggibile");
    return disk.saved[vault] ?? null;
  },
  setViewState: async (_key: string, value: unknown, vault = "") => void (disk.saved[vault] = value),
} }));

import { favoriteCommands, loadCommandMemory, recentCommands, rememberCommand, toggleFavorite } from "./command-memory";
import { settleStateWrites, state } from "./store";

describe("i comandi recenti e preferiti di un vault", () => {
  beforeEach(() => {
    disk.saved = {
      "/a": { recent: ["nota.nuova"], favorites: ["grafo.apri"] },
      "/b": { recent: ["cerca.apri"], favorites: [] },
      "/c": { recent: ["nota.nuova"], favorites: ["grafo.apri"] },
    };
    state.vaultRoot = "/a";
  });
  afterEach(async () => {
    await settleStateWrites("/a");
    await settleStateWrites("/b");
    disk.fails = false;
    disk.late = null;
    state.vaultRoot = "";
  });

  it("alla riapertura si ritrovano, e il primo comando non cancella i preferiti", async () => {
    await loadCommandMemory();
    expect(recentCommands()).toEqual(["nota.nuova"]);
    expect(favoriteCommands()).toEqual(["grafo.apri"]);
    rememberCommand("esporta.pdf");
    await settleStateWrites("/a");
    expect(disk.saved["/a"]).toEqual({ recent: ["esporta.pdf", "nota.nuova"], favorites: ["grafo.apri"] });
  });

  it("un comando lanciato prima della lettura si unisce a ciò che c'era", async () => {
    let arrive = (): void => {};
    disk.late = new Promise((resolve) => { arrive = resolve; });
    const loading = loadCommandMemory();
    rememberCommand("esporta.pdf");
    toggleFavorite("nota.nuova");
    arrive();
    await loading;
    await settleStateWrites("/a");
    const both = { recent: ["esporta.pdf", "nota.nuova"], favorites: ["grafo.apri", "nota.nuova"] };
    expect(disk.saved["/a"]).toEqual(both);
    expect(recentCommands()).toEqual(both.recent);
    expect(favoriteCommands()).toEqual(both.favorites);
  });

  it("una lettura fallita non copre ciò che è scritto", async () => {
    state.vaultRoot = "/c";
    disk.fails = true;
    await loadCommandMemory();
    rememberCommand("esporta.pdf");
    await settleStateWrites("/c");
    expect(disk.saved["/c"]).toEqual({ recent: ["nota.nuova"], favorites: ["grafo.apri"] });
  });

  it("cambiando vault, le liste di uno non finiscono nell'altro", async () => {
    await loadCommandMemory();
    state.vaultRoot = "/b";
    expect(favoriteCommands()).toEqual([]);
    await loadCommandMemory();
    rememberCommand("esporta.pdf");
    await settleStateWrites("/b");
    expect(disk.saved["/b"]).toEqual({ recent: ["esporta.pdf", "cerca.apri"], favorites: [] });
    expect(disk.saved["/a"]).toEqual({ recent: ["nota.nuova"], favorites: ["grafo.apri"] });
  });
});
