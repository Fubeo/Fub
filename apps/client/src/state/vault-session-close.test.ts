// @vitest-environment happy-dom

// La chiusura del vault («Chiudi il vault» nel menu del chip): scrive ciò che
// è in sospeso, lascia il segno che salta il vault iniziale, chiude nell'host
// e ricarica. Ogni guasto ferma la chiusura prima di dire il falso.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  drained: true,
  pending: [] as string[],
  /// Il testo che un editor non riesce a registrare.
  refused: [] as { doc: string; reason: string }[],
  frozen: false,
  onFreeze: (): void => {},
  closeVault: (_root: string): Promise<unknown[]> => Promise.resolve([]),
  openVault: (root: string): Promise<unknown> => Promise.resolve({ root }),
  alive: true,
  writing: Promise.resolve() as Promise<void>,
  spots: Promise.resolve() as Promise<void>,
  closed: [] as string[],
  reloads: [] as (string | null)[],
  steps: [] as string[],
  /// Il giro di chiusura che ricevono la registrazione e il salvataggio.
  closings: [] as unknown[],
  /// I documenti sporchi quando le sessioni del vault lasciato si smontano.
  dirty: [] as string[],
  onRecord: (_closing: unknown): void => {},
}));

vi.mock("../host/ipc", () => ({
  api: {
    closeVault: (root: string) => {
      world.closed.push(root);
      world.steps.push(`chiude ${sessionStorage.getItem("fub.vault-closed") ?? "senza segno"}`);
      return world.closeVault(root);
    },
    openVault: (root: string) => {
      world.steps.push(`apre ${root}`);
      return world.openVault(root);
    },
    setViewState: async (key: string) => {
      await world.writing;
      world.steps.push(`scrive ${key}`);
    },
  },
}));
// Le parti dell'apertura, che la chiusura non usa: montate davvero
// cercherebbero gli elementi di `index.html`.
vi.mock("./document-controller", () => ({
  showHeldDocuments: () => Promise.resolve(),
  freezeDocumentSurfaces: (frozen: boolean) => {
    world.frozen = frozen;
    world.steps.push(frozen ? "ferma" : "ridà");
    if (frozen) world.onFreeze();
  },
  // Dopo lo smontaggio delle sessioni l'apertura qui finisce.
  resetDocumentsForVault: () => {
    world.steps.push("smonta");
    world.alive = false;
    return Promise.resolve(world.dirty);
  },
}));
vi.mock("./layout", () => ({}));
vi.mock("../ui/primary-views", () => ({ setPrimaryViews: () => {} }));
vi.mock("../ui/commands", () => ({}));
vi.mock("./vault", () => ({}));
vi.mock("./kernel", () => ({ enterVault: () => false, leaveVault: () => {} }));
vi.mock("./document-windows", () => ({ adoptDocumentWindows: async () => {}, drainDocumentWindows: () => Promise.resolve(world.drained) }));
vi.mock("./document-session", () => ({
  flushPendingSave: (closing: unknown) => {
    world.closings.push(closing);
    world.steps.push("salva");
    return Promise.resolve(world.pending);
  },
  documentSessions: {
    recordHeld: (_id: unknown, _ms: unknown, closing: unknown) => {
      world.closings.push(closing);
      world.onRecord(closing);
      world.steps.push("registra");
      return Promise.resolve(world.refused);
    },
    holdsText: () => false,
    writesInFlight: () => false,
  },
}));
vi.mock("./resume", () => ({
  captureOpenSpots: () => world.steps.push("posti"),
  flushSpots: () => world.spots,
  loadSpots: () => Promise.resolve(),
}));
vi.mock("../ui/read-progress", () => ({
  flushReadProgress: () => Promise.resolve(),
  loadReadProgress: () => Promise.resolve(),
}));
vi.mock("../ui/intents", () => ({ reloadWithNotice: (notice: string | null) => world.reloads.push(notice) }));
vi.mock("../i18n/strings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../i18n/strings")>()),
  t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key),
}));

import { reloadExpected } from "./hold-surfaces";
import { Closing, HeldText, LEAVE_WAIT_MS } from "./document-session-held";
import { declareField } from "./open-fields";
import { state, writeState } from "./store";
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
  world.refused = [];
  world.dirty = [];
  world.onRecord = () => {};
  reloadExpected();
  world.frozen = false;
  world.onFreeze = () => {};
  world.openVault = (root) => Promise.resolve({ root });
  world.alive = true;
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

describe("open", () => {
  it("cambiando vault si registra prima di aprire, e di nuovo prima di smontare", async () => {
    await session(() => world.alive).open("/home/io/Altro");
    expect(world.steps).toEqual(["registra", "salva", "posti", "apre /home/io/Altro", "registra", "salva", "smonta"]);
    expect(notices).toEqual([]);
  });

  it("ciò che lo svuotamento ha lasciato non si riaspetta: il giro è uno solo, e il cambio dopo ne comincia un altro", async () => {
    world.closings.length = 0;
    await session(() => world.alive).open("/home/io/Altro");
    expect(world.closings).toHaveLength(4);
    expect(world.closings[0]).toBeInstanceOf(Closing);
    expect(new Set(world.closings).size).toBe(1);
    world.alive = true;
    await session(() => world.alive).open("/home/io/Terzo");
    expect(new Set(world.closings).size).toBe(2);
  });

  it("ciò che è rimasto in bozza si dice in bozza, non perso; il resto come prima", async () => {
    const held = new HeldText([], () => {});
    world.onRecord = (closing) => {
      (closing as Closing).leave(held);
      (closing as Closing).drafted.set(held, "conti.csv");
    };
    world.dirty = ["conti.csv", "nota.md"];
    await session().open("/home/io/Altro").catch(() => {});
    expect(notices.map(({ text }) => text)).toEqual(expect.arrayContaining([
      'demo.unsaved {"files":"nota.md"}',
      'vault.left_in_draft {"files":"conti.csv"}',
    ]));
  });

  it("un testo che non si registra ferma il cambio di vault", async () => {
    world.refused = [{ doc: "conti.csv", reason: "formula non valida" }];
    await session().open("/home/io/Altro");
    expect(world.steps).toEqual(["registra"]);
    expect(notices[0]!.text).toContain("formula non valida");
  });

  it("chi non prosegue ridà il fuoco, e un giro dopo non lo porta al campo di prima", async () => {
    const [old, now] = ["a", "b"].map(() => document.body.appendChild(document.createElement("input"))) as [HTMLInputElement, HTMLInputElement];
    world.drained = false;
    old.focus();
    await session().open("/home/io/Altro");
    expect(document.activeElement).toBe(old);
    world.drained = true;
    world.openVault = () => Promise.reject(new Error("non c'è"));
    await expect(session().open("/home/io/Altro")).rejects.toThrow("non c'è");
    expect(document.activeElement).toBe(old);
    now.focus();
    world.drained = false;
    await session().close();
    expect(document.activeElement).toBe(now);
    old.remove();
    now.remove();
  });

  it("una demo che non si prepara ridà il fuoco", async () => {
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    const demo = { prepare: () => Promise.reject(new Error("demo assente")), showEmpty: () => Promise.resolve() };
    await expect(session().switchTo("Demo", demo)).rejects.toThrow("demo assente");
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it("chi lascia il vault da sé (la demo) passa dallo stesso svuotamento", async () => {
    const demo = {
      prepare: () => { world.steps.push("demo"); return Promise.resolve(null); },
      showEmpty: () => Promise.resolve(),
    };
    expect(await session().switchTo("Demo", demo)).toBe("opened");
    expect(world.steps).toEqual(["registra", "salva", "posti", "demo"]);
    world.refused = [{ doc: "conti.csv", reason: "formula non valida" }];
    expect(await session().switchTo("Demo", demo)).toBe("stayed");
    expect(world.steps.filter((step) => step === "demo")).toHaveLength(1);
    expect(notices[0]!.text).toContain("formula non valida");
  });

  it("ciò che non si registra durante l'apertura, o resta in un campo, si dice", async () => {
    let stop = (): void => {};
    let commits = 0;
    world.openVault = (root) => {
      world.refused = [{ doc: "conti.csv", reason: "formula non valida" }];
      stop = declareField({ name: () => "Nota", holds: () => true, text: () => "x", commit: () => { commits++; } });
      return Promise.resolve({ root });
    };
    await session(() => world.alive).open("/home/io/Altro");
    stop();
    expect(notices.map(({ text }) => text)).toEqual(['demo.unsaved {"files":"conti.csv, Nota"}']);
    // Scriverebbe nel vault nuovo.
    expect(commits).toBe(0);
  });
});

describe("reopen", () => {
  it("scrive come si guardava il vault prima di chiuderlo", async () => {
    writeState("fub.test-vista", { a: 1 });
    await session(() => world.alive).reopen();
    const written = world.steps.findIndex((step) => step.startsWith("scrive"));
    const closed = world.steps.findIndex((step) => step.startsWith("chiude"));
    expect(written).toBeGreaterThanOrEqual(0);
    expect(world.steps.includes("posti")).toBe(true);
    expect(world.steps.indexOf("posti")).toBeLessThan(closed);
    expect(written).toBeLessThan(closed);
  });

  it("se non si riapre, dopo la ricarica dice anche ciò che la chiusura non ha salvato", async () => {
    vi.useFakeTimers();
    let answer!: () => void;
    try {
      world.writing = new Promise((done) => { answer = done; });
      writeState("bookmarks", { v: 4 });
      world.closeVault = () => Promise.resolve(["indice"]);
      world.openVault = () => Promise.reject(new Error("non si apre"));
      const again = session().reopen();
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS * 4);
      await again;
      expect(world.reloads).toHaveLength(1);
      const said = world.reloads[0]!.split("\n");
      expect(said[0]).toContain("settings.open_failed");
      expect(said.slice(1)).toEqual(["state.leave_unsaved", expect.stringContaining("vault.close.trouble")]);
    } finally {
      answer();
      await vi.advanceTimersByTimeAsync(0);
      world.writing = Promise.resolve();
      vi.useRealTimers();
    }
  });
});

describe("close", () => {
  it("un editor che non si ferma non lascia fermi gli altri", async () => {
    world.onFreeze = () => { throw new Error("guasto"); };
    await expect(session().close()).rejects.toThrow("guasto");
    expect(world.frozen).toBe(false);
    expect(world.closed).toEqual([]);
  });

  it("salva i posti, lascia il segno prima di chiudere nell'host, poi ricarica", async () => {
    await session().close();
    // Ciò che gli editor tengono si registra prima di fermarli, e restano fermi
    // finché la pagina non se ne va.
    expect(world.steps).toEqual(["registra", "ferma", "salva", "posti", "chiude /home/io/Appunti"]);
    expect(world.closed).toEqual(["/home/io/Appunti"]);
    expect(world.reloads).toEqual([null]);
    expect(notices).toEqual([]);
    // La ricarica è voluta: `beforeunload` non chiede.
    expect(reloadExpected()).toBe(true);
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

  it("un testo che non si registra ferma la chiusura, e gli editor restano scrivibili", async () => {
    world.refused = [{ doc: "conti.csv", reason: "formula non valida" }];
    await session().close();
    expect(world.steps).toEqual(["registra"]);
    expect(world.closed).toEqual([]);
    expect(notices).toHaveLength(1);
    expect(notices[0]!.text).toContain("formula non valida");
  });

  it("ciò che lo stato di vista deve ancora scrivere arriva prima della chiusura", async () => {
    let write!: () => void;
    world.writing = new Promise((done) => { write = done; });
    writeState("bookmarks", { v: 1 });
    const closing = session().close();
    await new Promise((done) => setTimeout(done, 20));
    expect(world.closed).toEqual([]);
    write();
    await closing;
    world.writing = Promise.resolve();
    expect(world.steps.slice(-2)).toEqual(["scrive bookmarks", "chiude /home/io/Appunti"]);
  });

  it("un host che non scrive non tiene chiuso il vault: si chiude, e dopo la ricarica lo si dice", async () => {
    vi.useFakeTimers();
    try {
      let answer!: () => void;
      world.writing = new Promise((done) => { answer = done; });
      writeState("bookmarks", { v: 2 });
      const closing = session().close();
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS * 3);
      await closing;
      expect(world.closed).toEqual(["/home/io/Appunti"]);
      expect(world.reloads).toEqual(["state.leave_unsaved"]);
      // Le prove dopo non devono aspettare questa scrittura.
      answer();
      await vi.advanceTimersByTimeAsync(0);
    } finally {
      world.writing = Promise.resolve();
      vi.useRealTimers();
    }
  });

  it("aprendone un altro, un host che tace a più passaggi si dice una volta", async () => {
    vi.useFakeTimers();
    let answer!: () => void;
    try {
      world.writing = world.spots = new Promise((done) => { answer = done; });
      writeState("bookmarks", { v: 3 });
      let alive = true;
      world.closeVault = () => { alive = false; return Promise.resolve([]); };
      const opening = session(() => alive).open("/home/io/Altro");
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS * 4);
      await opening;
      expect(world.closed).toEqual(["/home/io/Appunti"]);
      expect(notices).toEqual([{ text: "state.leave_unsaved", tone: "guasto" }]);
    } finally {
      answer();
      await vi.advanceTimersByTimeAsync(0);
      world.writing = world.spots = Promise.resolve();
      vi.useRealTimers();
    }
  });

  it("con un salvataggio in sospeso non chiude niente", async () => {
    world.pending = ["nota.md"];
    await session().close();
    expect(world.closed).toEqual([]);
    expect(world.reloads).toEqual([]);
    expect(world.frozen).toBe(false);
    expect(notices).toEqual([{ text: 'demo.unsaved {"files":"nota.md"}', tone: "guasto" }]);
    expect(takeClosedVault()).toBe(false);
  });

  it("una finestra di documento che non si svuota ferma la chiusura", async () => {
    world.drained = false;
    await session().close();
    expect(world.closed).toEqual([]);
    expect(world.reloads).toEqual([]);
    expect(world.frozen).toBe(false);
  });

  it("se l'host rifiuta, il vault resta aperto e il segno sparisce", async () => {
    world.closeVault = () => Promise.reject(new Error("lock occupato"));
    await session().close();
    expect(world.reloads).toEqual([]);
    expect(world.frozen).toBe(false);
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
    expect(world.frozen).toBe(false);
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
