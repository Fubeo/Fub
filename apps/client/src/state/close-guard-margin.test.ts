// @vitest-environment happy-dom

// Chiudere, ricaricare o cambiare vault subito dopo una modifica del margine: la
// disposizione aspetta di essere scritta, e nel vault suo. La guardia, il cambio
// di vault e la disposizione sono veri; finti sono l'host e i documenti.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  close: null as null | (() => Promise<boolean>),
  disk: new Map<string, unknown>(),
  steps: [] as string[],
  /// Una scrittura della disposizione: di serie va a buon fine.
  write: (): Promise<void> => Promise.resolve(),
  onOpen: (): void => {},
  /// Mentre il vault si svuota.
  onDrain: (): void => {},
  alive: true,
  /// Ciò che la ricarica dice, dopo.
  reloaded: null as null | string,
}));

vi.mock("../host/ipc", () => ({
  api: {
    viewState: async (_key: string, vault?: string) => world.disk.get(vault ?? "corrente") ?? null,
    setViewState: async (_key: string, value: unknown, vault?: string) => {
      await world.write();
      world.disk.set(vault ?? "corrente", value);
      world.steps.push(`scrive ${vault ?? "corrente"}`);
    },
    openVault: async (root: string) => {
      world.steps.push(`apre ${root}`);
      world.onOpen();
      return { root };
    },
    closeVault: async (root: string) => {
      world.steps.push(`chiude ${root}`);
      return [];
    },
  },
  onClose: (handler: () => Promise<boolean>) => {
    world.close = handler;
    return Promise.resolve(() => {});
  },
  onKernelEvent: () => Promise.resolve(() => {}),
}));
vi.mock("./document-controller", () => ({
  freezeDocumentSurfaces: () => {},
  showHeldDocuments: () => Promise.resolve(),
  // Dopo lo smontaggio delle sessioni l'apertura qui finisce.
  resetDocumentsForVault: () => {
    world.steps.push("smonta");
    world.alive = false;
    return Promise.resolve([]);
  },
}));
vi.mock("./document-windows", () => ({ drainDocumentWindows: async () => { world.onDrain(); return true; }, adoptDocumentWindows: async () => {} }));
vi.mock("./resume", () => ({ captureOpenSpots: () => {}, flushSpots: () => Promise.resolve(), loadSpots: () => Promise.resolve() }));
vi.mock("../ui/read-progress", () => ({ flushReadProgress: () => Promise.resolve(), loadReadProgress: () => Promise.resolve() }));
vi.mock("../ui/intents", () => ({ reloadWithNotice: (text: string | null) => { world.reloaded = text; } }));

import { t } from "../i18n/strings";
import { defaultLayout, renamedTab, type MarginLayout } from "../ui/margin/model";
import { vaultLayout } from "../ui/margin/vault-layout";
import { mountCloseGuard } from "./close-guard";
import { HELD_WAIT_MS, LEAVE_WAIT_MS } from "./document-session-held";
import { reloadExpected } from "./hold-surfaces";
import { state } from "./store";
import { createVaultSession } from "./vault-session";

const notices: string[] = [];
let count = 0;
let root = "";
let unmount: () => void;
let detach: () => void;

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const reloadAsks = (): boolean => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
const name = (to: string, vault = root): void => vaultLayout(vault).change((now) => renamedTab(now, "n1", to));
const nameOn = (vault: string) => (world.disk.get(vault) as MarginLayout | undefined)?.tabs.find((tab) => tab.id === "n1")?.name;
/// Una scrittura che risponde quando lo si dice.
function hold(): () => void {
  let go!: () => void;
  const gate = new Promise<void>((resolve) => (go = resolve));
  world.write = () => gate;
  return go;
}
const session = () => createVaultSession({
  alive: () => world.alive,
  notify: (text) => void notices.push(text),
  setWatcherOff: () => {},
  showVaultName: () => {},
  enterSidebar: () => {},
  mountDeclaredViews: () => Promise.resolve(),
  syncRail: () => {},
});
/// Una chiusura chiesta: `now` è `null` finché aspetta.
function closing() {
  const end: { now: boolean | null } = { now: null };
  void world.close!().then((closed) => { end.now = closed; });
  return end;
}

beforeEach(async () => {
  notices.length = 0;
  world.steps.length = 0;
  world.write = () => Promise.resolve();
  world.onOpen = () => {};
  world.onDrain = () => {};
  world.alive = true;
  root = `/margine-${(count += 1)}`;
  state.vaultRoot = root;
  world.disk.set(root, defaultLayout());
  reloadExpected();
  unmount = mountCloseGuard({ notify: (message) => void notices.push(message) });
  detach = vaultLayout(root).attach([], () => {});
  await settle();
});
afterEach(async () => {
  vi.useRealTimers();
  world.write = () => Promise.resolve();
  await settle();
  detach();
  unmount();
  state.vaultRoot = "";
});

describe("una modifica del margine e subito dopo", () => {
  it("la chiusura: aspetta che l'host l'abbia scritta", async () => {
    const go = hold();
    name("Bozze");
    const end = closing();
    await settle();
    expect(end.now).toBeNull();
    go();
    await vi.waitFor(() => expect(end.now).toBe(true));
    expect(nameOn(root)).toBe("Bozze");
    expect(notices).toEqual([]);
  });

  it("la chiusura mentre la disposizione salvata sta ancora arrivando", async () => {
    const other = `${root}-altra`;
    world.disk.set(other, renamedTab(defaultLayout(), "n2", "Legami miei"));
    state.vaultRoot = other;
    const stop = vaultLayout(other).attach([], () => {});
    name("Bozze", other);
    expect(await world.close!()).toBe(true);
    expect(nameOn(other)).toBe("Bozze");
    expect((world.disk.get(other) as MarginLayout).tabs.find((tab) => tab.id === "n2")?.name).toBe("Legami miei");
    stop();
  });

  it("la ricarica chiede finché la scrittura è in viaggio, e poi no", async () => {
    const go = hold();
    name("Bozze");
    expect(reloadAsks()).toBe(true);
    go();
    await settle();
    expect(nameOn(root)).toBe("Bozze");
    expect(reloadAsks()).toBe(false);
  });

  it("il cambio di vault: è scritta nel vault suo prima di aprire l'altro", async () => {
    name("Bozze");
    await session().open(`${root}-nuovo`);
    expect(world.steps.slice(0, 2)).toEqual([`scrive ${root}`, `apre ${root}-nuovo`]);
    expect(nameOn(root)).toBe("Bozze");
    expect(nameOn(`${root}-nuovo`)).toBeUndefined();
    expect(world.disk.has("corrente")).toBe(false);
  });

  it("fatta mentre l'altro vault si apre: va nel suo, prima di smontare, e non si dice persa", async () => {
    world.onOpen = () => name("Bozze");
    await session().open(`${root}-nuovo`);
    expect(world.steps).toEqual([`apre ${root}-nuovo`, `scrive ${root}`, "smonta"]);
    expect(notices).toEqual([]);
  });

  it.each(["close", "reopen"] as const)("%s: è scritta prima che l'host lasci il vault", async (how) => {
    name("Bozze");
    await session()[how]();
    expect(world.steps.slice(0, 2)).toEqual([`scrive ${root}`, `chiude ${root}`]);
    expect(nameOn(root)).toBe("Bozze");
  });
});

describe("la disposizione che non si scrive", () => {
  it("fatta mentre l'altro si apre e l'host tace: si passa, e lo si dice una volta", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1 });
    let go = () => {};
    try {
      world.onOpen = () => {
        go = hold();
        name("Letture");
      };
      const opening = session().open("/altro");
      await vi.advanceTimersByTimeAsync((HELD_WAIT_MS + LEAVE_WAIT_MS) * 3);
      await opening;
      expect(world.steps).toContain("smonta");
      expect(notices).toEqual([t("demo.unsaved", { files: t("margine.region") })]);
    } finally {
      go();
      vi.useRealTimers();
    }
  });

  it("fatta mentre si riapre lo stesso vault e l'host tace: si passa, e lo si dice una volta", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1 });
    let go = () => {};
    try {
      world.onDrain = () => {
        go = hold();
        name("Letture");
      };
      const opening = session().reopen();
      await vi.advanceTimersByTimeAsync((HELD_WAIT_MS + LEAVE_WAIT_MS) * 4);
      await opening;
      expect(world.steps).toContain(`chiude ${root}`);
      expect(notices).toEqual([t("demo.unsaved", { files: t("margine.region") })]);
    } finally {
      go();
      vi.useRealTimers();
    }
  });

  it("fatta mentre si riapre, l'host tace e il vault non si apre: lo dice il benvenuto", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1 });
    let go = () => {};
    try {
      world.onDrain = () => {
        go = hold();
        name("Letture");
      };
      world.onOpen = () => { throw new Error("non si apre"); };
      const opening = session().reopen();
      await vi.advanceTimersByTimeAsync((HELD_WAIT_MS + LEAVE_WAIT_MS) * 4);
      await opening;
      expect(world.reloaded).toBe(`${t("settings.open_failed", { reason: "non si apre" })}\n${t("state.leave_unsaved")}`);
    } finally {
      go();
      vi.useRealTimers();
    }
  });

  it("l'host la rifiuta: la prima chiusura lo dice, la seconda riprova ed esce", async () => {
    world.write = () => Promise.reject(new Error("disco pieno"));
    name("Bozze");
    expect(await world.close!()).toBe(false);
    expect(notices).toEqual([
      t("document.close_failed", { reason: t("document.held", { doc: t("margine.region"), reason: t("document.held_leave", { reason: "disco pieno" }) }) }),
    ]);
    expect(await world.close!()).toBe(true);
    expect(notices).toHaveLength(1);
  });

  it("l'host tace: la prima chiusura lo dice, la seconda aspetta poco ed esce", async () => {
    vi.useFakeTimers();
    const go = hold();
    name("Bozze");
    const first = closing();
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS + 500);
    expect(first.now).toBe(false);
    expect(notices).toHaveLength(1);
    const second = closing();
    await vi.advanceTimersByTimeAsync(2 * LEAVE_WAIT_MS + 500);
    expect(second.now).toBe(true);
    expect(notices).toHaveLength(1);
    go();
  });

  it("il vault che l'host ha già lasciato non ferma nessuno, e la modifica torna quando si riapre", async () => {
    world.write = () => Promise.reject({ kind: "not_found", message: "chiuso" });
    name("Bozze");
    await settle();
    expect(reloadAsks()).toBe(false);
    expect(await world.close!()).toBe(true);
    world.write = () => Promise.resolve();
    detach();
    detach = vaultLayout(root).attach([], () => {});
    await settle();
    expect(nameOn(root)).toBe("Bozze");
  });
});
