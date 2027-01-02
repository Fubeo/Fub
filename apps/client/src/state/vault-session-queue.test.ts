// @vitest-environment happy-dom

// Aprire, riaprire e chiudere passano da una coda sola: due scelte vicine
// lasciano aperta nell'host soltanto l'ultima.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  /// I vault aperti nell'host.
  host: new Set<string>(),
  steps: [] as string[],
  adopted: [] as string[],
  /// Le aperture che aspettano un via, per radice.
  gates: new Map<string, Promise<void>>(),
  /// Il testo ancora da salvare, per vault.
  pending: new Map<string, string[]>(),
  current: (): string => "",
  reloads: 0,
  /// Il vault corrente dell'host.
  hostCurrent: "",
  /// La chiusura nell'host aspetta questa.
  closing: Promise.resolve() as Promise<void>,
  frozen: false,
  /// Il rientro delle bozze aspetta questa.
  drafts: Promise.resolve() as Promise<void>,
  /// Lo stato di vista, letto entrando in un vault, aspetta questa.
  viewed: Promise.resolve() as Promise<void>,
  /// L'errore che la prossima `synchronize` lancia, una volta sola.
  syncError: null as Error | null,
  /// L'errore che `mountDeclaredViews` lancia.
  viewsError: null as Error | null,
  /// La risposta di `vaultStatus`, per radice (se manca: sorvegliato).
  statusGates: new Map<string, Promise<{ watching: boolean }>>(),
  /// La risposta di `recordHeld`, se bloccata (una volta sola).
  recordHeld: null as Promise<{ doc: string; reason: string }[]> | null,
  /// Quante volte è stato chiesto di svuotare le finestre di documento.
  drained: 0,
  /// Lo smontaggio delle sessioni, se bloccato (una volta sola).
  resetting: null as Promise<string[]> | null,
  /// I vault dei quali non si ascoltano più i fatti.
  left: [] as string[],
  /// Con che cosa si apre un vault senza schede; `null`: c'è una scheda.
  firstNote: null as (() => Promise<string>) | null,
}));

vi.mock("../host/ipc", () => ({
  api: {
    openVault: async (root: string) => {
      world.steps.push(`apre ${root}`);
      await world.gates.get(root);
      if (root === "/guasto") throw new Error("non si apre");
      world.host.add(root);
      world.hostCurrent = root;
      return { root, unread: [], extensions: [] };
    },
    closeVault: async (root: string) => {
      world.steps.push(`chiude ${root}`);
      await world.closing;
      world.host.delete(root);
      if (world.hostCurrent === root) world.hostCurrent = [...world.host].slice(-1)[0] ?? "";
      return [];
    },
    pendingKeybindings: async () => ({}),
    setViewState: async () => {},
    viewState: async () => null,
  },
}));
vi.mock("../host/query", () => ({
  vaultStatus: async () => world.statusGates.get(world.current()) ?? { watching: true },
}));
vi.mock("./document-controller", () => ({
  showHeldDocuments: async () => {},
  freezeDocumentSurfaces: (on: boolean) => { world.frozen = on; },
  resetDocumentsForVault: async () => {
    const gate = world.resetting;
    world.resetting = null;
    return gate ? await gate : [];
  },
  synchronize: async () => {
    const error = world.syncError;
    world.syncError = null;
    if (error) throw error;
  },
  recoverDrafts: async () => {
    world.steps.push(`bozze ${state.vaultRoot}`);
    await world.drafts;
    return 0;
  },
  openingsSoFar: () => 0,
  openDocument: async () => true,
}));
vi.mock("./layout", () => ({ activeTab: () => (world.firstNote ? null : {}), loadLayout: async () => { await world.viewed; } }));
vi.mock("./organization", () => ({ loadOrganization: async () => {} }));
vi.mock("./pane-mode", () => ({ preferredPaneMode: () => "read" }));
vi.mock("../ui/primary-views", () => ({ setPrimaryViews: () => {} }));
vi.mock("../ui/commands", () => ({ allCommands: () => [], keybindingKey: (id: string) => id, loadKeyOverrides: async () => {} }));
vi.mock("../ui/key-conflicts", () => ({ conflictMessage: () => null }));
vi.mock("./vault", () => ({ beforeNote: async () => (await world.firstNote?.()) ?? null, loadCommandSpecs: async () => {} }));
vi.mock("./kernel", () => ({ enterVault: () => false, leaveVault: (root: string) => { world.left.push(root); } }));
vi.mock("./document-windows", () => ({
  adoptDocumentWindows: async () => { world.adopted.push(vaultOpening() ? "apertura in corso" : state.vaultRoot ?? ""); },
  drainDocumentWindows: async () => { world.drained++; return true; },
}));
vi.mock("./document-session", () => ({
  flushPendingSave: async () => {
    const root = world.current();
    world.steps.push(`salva ${root}`);
    return world.pending.get(root) ?? [];
  },
  documentSessions: {
    recordHeld: async () => {
      const gate = world.recordHeld;
      world.recordHeld = null;
      return gate ? await gate : [];
    },
    holdsText: () => false,
    writesInFlight: () => false,
  },
}));
vi.mock("./resume", () => ({ captureOpenSpots: () => {}, flushSpots: async () => {}, loadSpots: async () => {} }));
vi.mock("../ui/read-progress", () => ({ flushReadProgress: async () => {}, loadReadProgress: async () => {} }));
vi.mock("../ui/margin/vault-layout", () => ({ flushMarginLayouts: async () => {}, marginLayoutsPending: () => false }));
vi.mock("../ui/intents", () => ({ reloadWithNotice: () => { world.reloads++; } }));

import { reloadExpected } from "./hold-surfaces";
import { state, vaultOpening } from "./store";
import { CHOICE_PATIENCE_MS } from "./vault-queue";
import { createVaultSession, takeClosedVault, takeNextVault, type VaultChange, type VaultSessionPorts } from "./vault-session";

const notices: string[] = [];

function session(overrides: Partial<VaultSessionPorts> = {}) {
  return createVaultSession({
    alive: () => true,
    notify: (text) => { notices.push(text); },
    setWatcherOff: () => {},
    showVaultName: () => {},
    enterSidebar: () => {},
    mountDeclaredViews: async () => { if (world.viewsError) throw world.viewsError; },
    syncRail: () => {},
    ...overrides,
  });
}

/// Ferma l'apertura di `root`: quella che torna la lascia andare.
function hold(root: string): () => void {
  let go!: () => void;
  world.gates.set(root, new Promise((done) => { go = done; }));
  return go;
}

const settle = () => new Promise((done) => setTimeout(done, 5));

beforeEach(() => {
  world.current = () => state.vaultRoot;
  world.host = new Set(["/primo"]);
  world.steps.length = 0;
  world.adopted.length = 0;
  world.gates.clear();
  world.pending.clear();
  world.reloads = 0;
  world.hostCurrent = "/primo";
  world.closing = Promise.resolve();
  world.frozen = false;
  world.drafts = Promise.resolve();
  world.viewed = Promise.resolve();
  world.syncError = null;
  world.viewsError = null;
  world.statusGates.clear();
  world.recordHeld = null;
  world.drained = 0;
  world.resetting = null;
  world.left.length = 0;
  world.firstNote = null;
  notices.length = 0;
  sessionStorage.clear();
  state.vaultRoot = "/primo";
});

/// La demo come la fa l'host: la apre e la rende corrente da sé.
function demoChange(ready: Promise<void> = Promise.resolve()): VaultChange {
  return {
    keepLeft: true,
    prepare: async () => {
      world.steps.push("prepara la demo");
      await ready;
      world.host.add("/demo");
      world.hostCurrent = "/demo";
      return "/demo";
    },
    showEmpty: async () => { state.vaultRoot = ""; },
  };
}

afterEach(() => {
  vi.useRealTimers();
  reloadExpected();
  state.vaultRoot = "";
});

it("due scelte vicine: nell'host resta aperta soltanto l'ultima, anche se la prima risponde dopo", async () => {
  const go = hold("/a");
  const vaults = session();
  const first = vaults.open("/a");
  await settle();
  const second = vaults.open("/b");
  await settle();
  go();
  await Promise.all([first, second]);
  expect([...world.host]).toEqual(["/b"]);
  expect(state.vaultRoot).toBe("/b");
  expect(notices).toEqual([]);
});

it("una scelta superata mentre aspettava non parte", async () => {
  const go = hold("/a");
  const vaults = session();
  const all = [vaults.open("/a"), vaults.open("/b"), vaults.open("/c")];
  await settle();
  go();
  await Promise.all(all);
  expect(world.steps.filter((step) => step.startsWith("apre"))).toEqual(["apre /a", "apre /c"]);
  // Le finestre di documento rimaste si riprendono a vault aperto, e solo per
  // quello che resta: il loro testo si confronta con le sue note, e con le
  // bozze già rientrate.
  expect(world.adopted[world.adopted.length - 1]).toBe("/c");
  expect([...world.host]).toEqual(["/c"]);
});

it("un'apertura che fallisce lascia usabile il vault di prima, e la scelta dopo si apre", async () => {
  const vaults = session();
  await expect(vaults.open("/guasto")).rejects.toThrow("non si apre");
  expect(state.vaultRoot).toBe("/primo");
  expect([...world.host]).toEqual(["/primo"]);
  const go = hold("/guasto");
  const broken = vaults.open("/guasto");
  await settle();
  const next = vaults.open("/b");
  go();
  await expect(broken).rejects.toThrow("non si apre");
  await next;
  expect([...world.host]).toEqual(["/b"]);
});

it("il testo che non si salva nel vault appena aperto ferma la scelta dopo: resta quello, col suo testo", async () => {
  const go = hold("/a");
  const vaults = session();
  const first = vaults.open("/a");
  await settle();
  const second = vaults.open("/b");
  world.pending.set("/a", ["nota.md"]);
  go();
  await Promise.all([first, second]);
  expect(state.vaultRoot).toBe("/a");
  expect([...world.host]).toEqual(["/a"]);
  expect(notices).toHaveLength(1);
  expect(notices[0]).toContain("nota.md");
});

it("una riapertura chiesta per il vault di prima non riapre quello nuovo", async () => {
  const go = hold("/a");
  const vaults = session();
  const first = vaults.open("/a");
  await settle();
  const again = vaults.reopen();
  go();
  await Promise.all([first, again]);
  expect(world.steps.filter((step) => step.startsWith("chiude"))).toEqual(["chiude /primo"]);
  expect([...world.host]).toEqual(["/a"]);
});

describe("una riapertura che fallisce", () => {
  it("torna al benvenuto: la finestra non resta su un vault che l'host ha chiuso", async () => {
    state.vaultRoot = "/guasto";
    world.host = new Set(["/guasto"]);
    await session().reopen();
    expect(world.steps).toEqual(["salva /guasto", "chiude /guasto", "apre /guasto"]);
    expect(world.reloads).toBe(1);
    expect(takeClosedVault()).toBe(true);
    expect(takeNextVault()).toBeNull();
    // Fermi finché la pagina non se ne va.
    expect(world.frozen).toBe(true);
  });

  it("il vault scelto intanto si apre a pagina nuova, uno che non si era aperto prima no", async () => {
    const vaults = session();
    await expect(vaults.open("/guasto")).rejects.toThrow("non si apre");
    state.vaultRoot = "/guasto";
    const go = hold("/guasto");
    const again = vaults.reopen();
    await settle();
    const next = vaults.open("/b");
    go();
    await again;
    expect(await next).toBe("overtaken");
    expect(world.host.has("/b")).toBe(false);
    expect(takeNextVault()).toBe("/b");
  });

  it("scelto di nuovo lo stesso vault durante la riapertura, si apre a pagina nuova", async () => {
    const vaults = session();
    const stop = hold("/b");
    world.pending.set("/primo", ["nota.md"]);
    // La prima scelta non parte: qui resta una nota da salvare.
    expect(await vaults.open("/b")).toBe("stayed");
    stop();
    world.pending.clear();
    state.vaultRoot = "/guasto";
    const go = hold("/guasto");
    const again = vaults.reopen();
    await settle();
    const next = vaults.open("/b");
    go();
    await again;
    expect(await next).toBe("overtaken");
    expect(takeNextVault()).toBe("/b");
  });

  it("un guasto dopo l'apertura nell'host lascia la finestra nel suo vault", async () => {
    world.viewed = Promise.reject(new Error("vista illeggibile"));
    world.viewed.catch(() => {});
    await expect(session().reopen()).rejects.toThrow("vista illeggibile");
    expect([...world.host]).toEqual(["/primo"]);
    expect(world.reloads).toBe(0);
    expect(world.frozen).toBe(false);
  });
});

it("chiudere mentre un vault si apre chiude quello, non il vault di prima due volte", async () => {
  const go = hold("/a");
  const vaults = session();
  const first = vaults.open("/a");
  await settle();
  const closing = vaults.close();
  await settle();
  go();
  await Promise.all([first, closing]);
  expect([...world.host]).toEqual([]);
  expect(world.steps.filter((step) => step.startsWith("chiude"))).toEqual(["chiude /primo", "chiude /a"]);
  expect(world.reloads).toBe(1);
});

it("la demo chiesta dietro un'altra scelta parte da quella: ne salva il testo, e la lascia aperta per tornarci", async () => {
  const go = hold("/a");
  const vaults = session();
  const first = vaults.open("/a");
  await settle();
  const demo = vaults.switchTo("la demo", demoChange());
  go();
  await Promise.all([first, demo]);
  expect([...world.host]).toEqual(["/a", "/demo"]);
  const after = world.steps.slice(world.steps.indexOf("chiude /primo") + 1);
  expect(after.indexOf("salva /a")).toBeGreaterThanOrEqual(0);
  expect(after.indexOf("salva /a")).toBeLessThan(after.indexOf("prepara la demo"));
});

it("ogni scelta sa com'è finita: aperta, ferma dov'era, o superata", async () => {
  const go = hold("/a");
  const vaults = session();
  const all = [vaults.open("/a"), vaults.open("/b"), vaults.open("/c")];
  await settle();
  go();
  expect(await Promise.all(all)).toEqual(["overtaken", "overtaken", "opened"]);
  world.pending.set("/c", ["nota.md"]);
  expect(await vaults.open("/d")).toBe("stayed");
});

it("un vault scelto mentre la demo si prepara vince, e non resta aperto niente di mezzo", async () => {
  let ready!: () => void;
  const vaults = session();
  const demo = vaults.switchTo("la demo", demoChange(new Promise((done) => { ready = done; })));
  await settle();
  const chosen = vaults.open("/b");
  await settle();
  expect(world.steps).not.toContain("apre /b");
  ready();
  expect(await Promise.all([demo, chosen])).toEqual(["overtaken", "opened"]);
  expect(state.vaultRoot).toBe("/b");
  expect(world.hostCurrent).toBe("/b");
  expect([...world.host]).toEqual(["/b"]);
});

it("la demo che non si apre torna al vault detto dall'host", async () => {
  const vaults = session();
  const change = { ...demoChange(), prepare: async () => "/guasto", undo: async () => "/primo" };
  await expect(vaults.switchTo("la demo", change)).rejects.toThrow("non si apre");
  expect(state.vaultRoot).toBe("/primo");
  expect(world.hostCurrent).toBe("/primo");
});

describe("un vault che non risponde", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it("la scelta nuova parte dopo dieci secondi, con un avviso, e la risposta tardiva non cambia niente", async () => {
    const go = hold("/morto");
    const vaults = session();
    const stuck = vaults.open("/morto");
    await wait(60_000);
    expect(notices).toEqual([]);
    const chosen = vaults.open("/b");
    await wait(CHOICE_PATIENCE_MS - 1);
    expect(world.steps).not.toContain("apre /b");
    await wait(1);
    expect(await Promise.all([stuck, chosen])).toEqual(["overtaken", "opened"]);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("/morto");
    expect(state.vaultRoot).toBe("/b");
    go();
    await wait(1);
    expect(state.vaultRoot).toBe("/b");
    expect(world.hostCurrent).toBe("/b");
    expect([...world.host]).toEqual(["/b"]);
    expect(notices).toHaveLength(1);
  });

  it("abbandonata dopo l'ingresso e senza un vault dopo: le finestre si riprendono e le bozze rientrano", async () => {
    world.viewed = new Promise(() => {});
    const vaults = session();
    void vaults.open("/a");
    await wait(1);
    expect(state.vaultRoot).toBe("/a");
    expect(vaultOpening()).not.toBeNull();
    const next = expect(vaults.open("/guasto")).rejects.toThrow("non si apre");
    await wait(CHOICE_PATIENCE_MS);
    await next;
    expect(state.vaultRoot).toBe("/a");
    expect(vaultOpening()).toBeNull();
    // La prima appena abbandonata: chi viene dopo le svuota con l'apertura già finita.
    expect(world.adopted).toEqual(["/a", "/a"]);
    expect(world.steps.filter((step) => step.startsWith("bozze"))).toEqual(["bozze /a"]);
  });

  it("finché le bozze non sono rientrate l'apertura è in corso, e una abbandonata non chiude quella dopo", async () => {
    let back!: () => void;
    world.drafts = new Promise((resolve) => { back = resolve; });
    const vaults = session();
    void vaults.open("/a");
    await wait(1);
    expect(vaultOpening()).not.toBeNull();
    expect(world.adopted).toEqual([]);
    world.drafts = Promise.resolve();
    const go = hold("/b");
    const chosen = vaults.open("/b");
    await wait(CHOICE_PATIENCE_MS);
    const second = vaultOpening();
    expect(second).not.toBeNull();
    back();
    await wait(1);
    expect(vaultOpening()).toBe(second);
    go();
    expect(await chosen).toBe("opened");
    expect(vaultOpening()).toBeNull();
    expect(world.adopted[world.adopted.length - 1]).toBe("/b");
  });

  it("la demo che si prepara e una riapertura sono aperture in corso", async () => {
    const vaults = session();
    let ready!: () => void;
    const demo = vaults.switchTo("la demo", demoChange(new Promise((done) => { ready = done; })));
    await wait(1);
    expect(vaultOpening()).not.toBeNull();
    ready();
    await demo;
    expect(vaultOpening()).toBeNull();
    let closed!: () => void;
    world.closing = new Promise((resolve) => { closed = resolve; });
    const again = vaults.reopen();
    await wait(1);
    expect(vaultOpening()).not.toBeNull();
    closed();
    await again;
    expect(vaultOpening()).toBeNull();
    // Le finestre si riprendono appena rientrate le bozze, ad apertura finita.
    expect(world.adopted).not.toContain("apertura in corso");
  });

  it("da sola continua senza limite", async () => {
    const go = hold("/lento");
    const opening = session().open("/lento");
    await wait(CHOICE_PATIENCE_MS * 30);
    go();
    expect(await opening).toBe("opened");
    expect(state.vaultRoot).toBe("/lento");
    expect(notices).toEqual([]);
  });

  it("i dieci secondi partono da quando si sceglie, anche dietro a una riapertura", async () => {
    hold("/morto");
    const vaults = session();
    void vaults.open("/morto");
    await wait(1);
    void vaults.reopen();
    void vaults.open("/b");
    await wait(4_000);
    const last = vaults.open("/c");
    await wait(CHOICE_PATIENCE_MS);
    expect(await last).toBe("opened");
    expect(state.vaultRoot).toBe("/c");
    expect(world.steps).not.toContain("apre /b");
  });

  it("«Chiudi il vault» e la demo non restano ad aspettarlo", async () => {
    hold("/morto");
    const closing = session();
    void closing.open("/morto");
    await wait(1);
    const closed = closing.close();
    await wait(CHOICE_PATIENCE_MS);
    await closed;
    expect(world.reloads).toBe(1);
    expect([...world.host]).toEqual([]);

    const vaults = session();
    void vaults.open("/morto");
    await wait(1);
    const demo = vaults.switchTo("la demo", demoChange());
    await wait(CHOICE_PATIENCE_MS);
    expect(await demo).toBe("opened");
    expect(state.vaultRoot).toBe("/demo");
  });

  it("scelto di nuovo lo stesso, la prima risposta tardiva non lo chiude", async () => {
    const go = hold("/a");
    const vaults = session();
    void vaults.open("/a");
    await wait(1);
    world.gates.delete("/a");
    const again = vaults.open("/a");
    await wait(CHOICE_PATIENCE_MS);
    expect(await again).toBe("opened");
    go();
    await wait(1);
    expect([...world.host]).toEqual(["/a"]);
    expect(state.vaultRoot).toBe("/a");
  });

  it("una chiusura che non finisce non ricarica più la pagina, e lascia scrivere nel vault scelto dopo", async () => {
    let done!: () => void;
    world.closing = new Promise((resolve) => { done = resolve; });
    const vaults = session();
    const closing = vaults.close();
    await wait(1);
    expect(world.frozen).toBe(true);
    const chosen = vaults.open("/b");
    await wait(CHOICE_PATIENCE_MS);
    done();
    await wait(1);
    await closing;
    expect(await chosen).toBe("opened");
    expect(world.reloads).toBe(0);
    expect(world.frozen).toBe(false);
    expect(takeClosedVault()).toBe(false);
    expect(state.vaultRoot).toBe("/b");
    expect(world.hostCurrent).toBe("/b");
  });

  it("scelto di nuovo il vault che si stava chiudendo, la chiusura tardiva non lo lascia chiuso nell'host", async () => {
    let done!: () => void;
    world.closing = new Promise((resolve) => { done = resolve; });
    const vaults = session();
    const closing = vaults.close();
    await wait(1);
    const again = vaults.open("/primo");
    await wait(CHOICE_PATIENCE_MS);
    expect(await again).toBe("opened");
    done();
    await wait(1);
    await closing;
    expect(state.vaultRoot).toBe("/primo");
    expect([...world.host]).toEqual(["/primo"]);
    expect(world.hostCurrent).toBe("/primo");
    expect(world.reloads).toBe(0);
  });
});

it("un vault scelto mentre l'host chiude si apre a pagina nuova, non in quella che se ne va", async () => {
  let done!: () => void;
  world.closing = new Promise((resolve) => { done = resolve; });
  const vaults = session();
  const closing = vaults.close();
  await settle();
  const during = vaults.open("/b");
  done();
  await closing;
  expect(await during).toBe("overtaken");
  expect(world.reloads).toBe(1);
  expect(takeNextVault()).toBe("/b");
  // Anche a ricarica già chiesta l'host non apre niente che la pagina nuova non
  // sappia: l'ultimo scelto lo apre lei.
  expect(await vaults.open("/c")).toBe("overtaken");
  expect(world.steps.filter((step) => step.startsWith("apre"))).toEqual([]);
  expect([...world.host]).toEqual([]);
  expect(takeClosedVault()).toBe(true);
  expect(takeNextVault()).toBe("/c");
  expect(takeNextVault()).toBeNull();
});

it("un vault scelto mentre la chiusura sta ancora salvando si apre subito, senza ricaricare", async () => {
  const vaults = session();
  const closing = vaults.close();
  const chosen = vaults.open("/b");
  await closing;
  expect(await chosen).toBe("opened");
  expect(world.reloads).toBe(0);
  expect(world.frozen).toBe(false);
  expect([...world.host]).toEqual(["/b"]);
});

it("se mountDeclaredViews rifiuta il vault si apre, l'errore si dice, la rail si allinea e lo stato watcher arriva", async () => {
  const syncRail = vi.fn();
  const setWatcherOff = vi.fn();
  world.viewsError = new Error("view non montate");
  const outcome = await session({ syncRail, setWatcherOff }).open("/a");
  expect(outcome).toBe("opened");
  expect(notices).toEqual(["view non montate"]);
  expect(syncRail).toHaveBeenCalledTimes(1);
  expect(setWatcherOff).toHaveBeenLastCalledWith(false, expect.any(Function));
});

it("se synchronize rifiuta la prima volta il vault si apre e la barra laterale entra", async () => {
  const enterSidebar = vi.fn();
  world.syncError = new Error("tab rotta");
  const outcome = await session({ enterSidebar }).open("/a");
  expect(outcome).toBe("opened");
  expect(enterSidebar).toHaveBeenCalledWith("/a");
  expect(notices).toEqual(["tab rotta"]);
});

it("una risposta tardiva di vaultStatus di un'apertura abbandonata non tocca il segnale del vault aperto dopo", async () => {
  vi.useFakeTimers();
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  let answerA!: (status: { watching: boolean }) => void;
  world.statusGates.set("/a", new Promise((resolve) => { answerA = resolve; }));
  world.statusGates.set("/b", Promise.resolve({ watching: false }));
  const setWatcherOff = vi.fn();
  const vaults = session({ setWatcherOff });
  const openA = vaults.open("/a");
  await wait(1);
  expect(state.vaultRoot).toBe("/a");
  const openB = vaults.open("/b");
  await wait(CHOICE_PATIENCE_MS);
  expect(await Promise.all([openA, openB])).toEqual(["overtaken", "opened"]);
  expect(state.vaultRoot).toBe("/b");
  expect(setWatcherOff).toHaveBeenLastCalledWith(true, expect.any(Function));
  const calls = setWatcherOff.mock.calls.length;
  answerA({ watching: true });
  await wait(1);
  expect(setWatcherOff).toHaveBeenCalledTimes(calls);
});

it("una chiusura abbandonata durante recordHeld che risponde dopo non ferma gli editor né svuota le finestre di documento", async () => {
  vi.useFakeTimers();
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  let answerHeld!: (refused: { doc: string; reason: string }[]) => void;
  world.recordHeld = new Promise((resolve) => { answerHeld = resolve; });
  const vaults = session();
  const closing = vaults.close();
  await wait(1);
  expect(world.frozen).toBe(false);
  expect(world.drained).toBe(0);
  const chosen = vaults.open("/b");
  await wait(CHOICE_PATIENCE_MS);
  expect(await chosen).toBe("opened");
  expect(state.vaultRoot).toBe("/b");
  expect(world.frozen).toBe(false);
  const drained = world.drained;
  answerHeld([]);
  await wait(1);
  await closing;
  expect(world.frozen).toBe(false);
  expect(world.drained).toBe(drained);
});

describe("un'apertura abbandonata che risponde dopo", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it("durante recordHeld non svuota le finestre di documento e non toglie il fuoco a chi scrive adesso", async () => {
    let answerHeld!: (refused: { doc: string; reason: string }[]) => void;
    world.recordHeld = new Promise((resolve) => { answerHeld = resolve; });
    const vaults = session();
    const stuck = vaults.open("/a");
    await wait(1);
    const chosen = vaults.open("/b");
    await wait(CHOICE_PATIENCE_MS);
    expect(await Promise.all([stuck, chosen])).toEqual(["overtaken", "opened"]);
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    let blurred = 0;
    field.addEventListener("blur", () => { blurred++; });
    const drained = world.drained;
    const steps = world.steps.length;
    answerHeld([]);
    await wait(1);
    expect(blurred).toBe(0);
    expect(document.activeElement).toBe(field);
    expect(world.drained).toBe(drained);
    // Finita quella abbandonata, all'host si ridice solo il vault scelto.
    expect(world.steps.slice(steps)).toEqual(["apre /b"]);
    field.remove();
  });

  it("un rifiuto arrivato tardi non è un avviso per il vault di adesso", async () => {
    let answerHeld!: (refused: { doc: string; reason: string }[]) => void;
    world.recordHeld = new Promise((resolve) => { answerHeld = resolve; });
    const vaults = session();
    void vaults.open("/a");
    await wait(1);
    const chosen = vaults.open("/b");
    await wait(CHOICE_PATIENCE_MS);
    expect(await chosen).toBe("opened");
    const said = notices.length;
    answerHeld([{ doc: "conti.csv", reason: "formula non valida" }]);
    await wait(1);
    expect(notices).toHaveLength(said);
  });

  it("scelto di nuovo il vault di prima mentre le sue sessioni si smontano, i suoi fatti arrivano ancora", async () => {
    let answerReset!: (dirty: string[]) => void;
    world.resetting = new Promise((resolve) => { answerReset = resolve; });
    const vaults = session();
    const stuck = vaults.open("/a");
    await wait(1);
    const back = vaults.open("/primo");
    await wait(CHOICE_PATIENCE_MS);
    expect(await Promise.all([stuck, back])).toEqual(["overtaken", "opened"]);
    expect(state.vaultRoot).toBe("/primo");
    answerReset(["conti.csv"]);
    await wait(1);
    expect(world.left).not.toContain("/primo");
    // Quel testo non è salvo, e nessun altro lo sa.
    expect(notices.some((notice) => notice.includes("conti.csv"))).toBe(true);
  });
});

it("la prima nota che non si trova non fa sembrare fallita un'apertura riuscita", async () => {
  world.firstNote = () => Promise.reject(new Error("nessuna risposta"));
  expect(await session().open("/a")).toBe("opened");
  expect(state.vaultRoot).toBe("/a");
  expect(notices).toEqual(["nessuna risposta"]);
});
