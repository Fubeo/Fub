// @vitest-environment happy-dom

// La chiusura del vault («Chiudi il vault» nel menu del chip): scrive ciò che
// è in sospeso, lascia il segno che salta il vault iniziale, chiude nell'host
// e ricarica. Ogni guasto ferma la chiusura prima di dire il falso.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  drained: true,
  pending: [] as string[],
  closeVault: (_root: string): Promise<unknown[]> => Promise.resolve([]),
  closed: [] as string[],
  reloads: [] as (string | null)[],
  steps: [] as string[],
}));

vi.mock("../host/ipc", () => ({
  api: {
    closeVault: (root: string) => {
      world.closed.push(root);
      world.steps.push(`chiude ${sessionStorage.getItem("fub.vault-closed") ?? "senza segno"}`);
      return world.closeVault(root);
    },
  },
}));
// Le parti dell'apertura, che la chiusura non usa: montate davvero
// cercherebbero gli elementi di `index.html`.
vi.mock("./document-controller", () => ({}));
vi.mock("./layout", () => ({}));
vi.mock("../ui/primary-views", () => ({}));
vi.mock("../ui/commands", () => ({}));
vi.mock("./vault", () => ({}));
vi.mock("./kernel", () => ({}));
vi.mock("./document-windows", () => ({ drainDocumentWindows: () => Promise.resolve(world.drained) }));
vi.mock("./document-session", () => ({ flushPendingSave: () => Promise.resolve(world.pending) }));
vi.mock("./resume", () => ({
  captureOpenSpots: () => world.steps.push("posti"),
  flushSpots: () => Promise.resolve(),
  loadSpots: () => Promise.resolve(),
}));
vi.mock("../ui/read-progress", () => ({ flushReadProgress: () => Promise.resolve() }));
vi.mock("../ui/intents", () => ({ reloadWithNotice: (notice: string | null) => world.reloads.push(notice) }));
vi.mock("../i18n/strings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../i18n/strings")>()),
  t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key),
}));

import { state } from "./store";
import { createVaultSession, takeClosedVault } from "./vault-session";

const notices: { text: string; tone: string | undefined }[] = [];

function session(alive: () => boolean = () => true) {
  return createVaultSession({
    alive,
    notify: (text, tone) => notices.push({ text, tone }),
    setWatcherOff: () => {},
    showVaultName: () => {},
    enterSidebar: () => {},
    mountDeclaredViews: () => Promise.resolve(),
    syncRail: () => {},
  });
}

beforeEach(() => {
  world.drained = true;
  world.pending = [];
  world.closeVault = () => Promise.resolve([]);
  world.closed.length = 0;
  world.reloads.length = 0;
  world.steps.length = 0;
  notices.length = 0;
  sessionStorage.clear();
  state.vaultRoot = "/home/io/Appunti";
});

afterEach(() => {
  state.vaultRoot = "";
  sessionStorage.clear();
});

describe("close", () => {
  it("salva i posti, lascia il segno prima di chiudere nell'host, poi ricarica", async () => {
    await session().close();
    expect(world.steps).toEqual(["posti", "chiude /home/io/Appunti"]);
    expect(world.closed).toEqual(["/home/io/Appunti"]);
    expect(world.reloads).toEqual([null]);
    expect(notices).toEqual([]);
    // Dopo la ricarica l'avvio salta il vault iniziale una volta sola.
    expect(takeClosedVault()).toBe(true);
    expect(takeClosedVault()).toBe(false);
  });

  it("ciò che l'host non ha chiuso bene si dice dopo la ricarica", async () => {
    world.closeVault = () => Promise.resolve([new Error("indice non scritto")]);
    await session().close();
    expect(world.reloads).toHaveLength(1);
    expect(world.reloads[0]).toContain("vault.close.trouble");
    expect(world.reloads[0]).toContain("indice non scritto");
  });

  it("con un salvataggio in sospeso non chiude niente", async () => {
    world.pending = ["nota.md"];
    await session().close();
    expect(world.closed).toEqual([]);
    expect(world.reloads).toEqual([]);
    expect(notices).toEqual([{ text: 'demo.unsaved {"files":"nota.md"}', tone: "guasto" }]);
    expect(takeClosedVault()).toBe(false);
  });

  it("una finestra di documento che non si svuota ferma la chiusura", async () => {
    world.drained = false;
    await session().close();
    expect(world.closed).toEqual([]);
    expect(world.reloads).toEqual([]);
  });

  it("se l'host rifiuta, il vault resta aperto e il segno sparisce", async () => {
    world.closeVault = () => Promise.reject(new Error("lock occupato"));
    await session().close();
    expect(world.reloads).toEqual([]);
    expect(notices).toHaveLength(1);
    expect(notices[0]!.tone).toBe("guasto");
    expect(notices[0]!.text).toContain("lock occupato");
    expect(takeClosedVault()).toBe(false);
  });

  it("un vault che l'host non conosce più si chiude lo stesso", async () => {
    world.closeVault = () => Promise.reject({ kind: "not_found", message: "sparito" });
    await session().close();
    expect(world.reloads).toEqual([null]);
  });

  it("senza storage non chiude niente: la ricarica riaprirebbe il vault", async () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => null,
      removeItem: () => {},
      setItem: () => {
        throw new Error("storage pieno");
      },
    });
    try {
      await session().close();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(world.closed).toEqual([]);
    expect(world.reloads).toEqual([]);
    expect(notices).toEqual([{ text: "vault.close.no_storage", tone: "guasto" }]);
  });

  it("senza un vault aperto, o con la finestra già chiusa, non fa niente", async () => {
    state.vaultRoot = "";
    await session().close();
    state.vaultRoot = "/home/io/Appunti";
    await session(() => false).close();
    expect(world.steps).toEqual([]);
    expect(world.reloads).toEqual([]);
  });
});
