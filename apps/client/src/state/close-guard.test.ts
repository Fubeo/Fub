// @vitest-environment happy-dom

// La chiusura della finestra e la ricarica della pagina, con le sessioni vere e
// superfici finte che, come la cella di un foglio, tengono il testo per sé e lo
// **buttano** se le si mette in sola lettura prima di averlo registrato.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  close: null as null | (() => Promise<boolean>),
  drain: async (): Promise<boolean> => true,
  scopes: [] as string[],
  freeze: [] as boolean[],
  onFreeze: (_frozen: boolean): void => {},
  sessions: null as unknown,
  /// La scrittura di uno stato di vista, e il salvataggio dei punti di lettura.
  writing: Promise.resolve() as Promise<void>,
  spots: Promise.resolve() as Promise<void>,
}));

vi.mock("../host/ipc", () => ({
  api: { setViewState: () => world.writing },
  onClose: (handler: () => Promise<boolean>) => {
    world.close = handler;
    return Promise.resolve(() => {});
  },
}));
vi.mock("./document-controller", () => ({
  showHeldDocuments: () => Promise.resolve(),
  freezeDocumentSurfaces: (frozen: boolean) => {
    world.freeze.push(frozen);
    world.onFreeze(frozen);
  },
}));
vi.mock("./document-windows", () => ({ drainDocumentWindows: (scope: string) => { world.scopes.push(scope); return world.drain(); } }));
vi.mock("./resume", () => ({ captureOpenSpots: () => {}, flushSpots: () => world.spots }));
vi.mock("../ui/read-progress", () => ({ flushReadProgress: () => Promise.resolve() }));
vi.mock("./document-session", async (importOriginal) => {
  const real = await importOriginal<typeof import("./document-session")>();
  const now = () => world.sessions as InstanceType<typeof real.DocumentSessionCollection>;
  return {
    ...real,
    get documentSessions() {
      return now();
    },
    flushBeforeClose: (closing?: Closing) => now().flushBeforeClose(closing),
  };
});

import { t } from "../i18n/strings";
import { mountCloseGuard } from "./close-guard";
import { DocumentSessionCollection } from "./document-session";
import type { DocumentSurface } from "./document-session-contract";
import { type Closing, HELD_WAIT_MS, LEAVE_WAIT_MS, heldReason } from "./document-session-held";
import { RECORD_WAIT_MS } from "./hold-surfaces";
import { expectReload } from "./hold-surfaces";
import { declareField } from "./open-fields";
import { state, writeState } from "./store";
import { acceptText, fakeApi } from "./document-session-test-support";

const DOC = "conti.csv";
const notices: string[] = [];
let api: ReturnType<typeof fakeApi>;
let sessions: DocumentSessionCollection;
let unmount: () => void;

/// Una cella aperta: `type` ci scrive, `commit` decide come si registra.
function cell(doc: string, options: { commit?: (write: () => void) => void | Promise<void>; knows?: boolean } = {}) {
  let typed: string | null = null;
  let listener: ((pending: boolean) => void) | null = null;
  const drop = (): void => {
    typed = null;
    listener?.(false);
  };
  const write = (): void => {
    if (typed === null) return;
    acceptText(sessions, doc, typed, "cella");
    drop();
  };
  const surface: DocumentSurface = {
    id: "cella",
    sync: () => {},
    pendingText: () => (options.knows === false ? null : typed),
    commitPending: () => (options.commit ? options.commit(write) : write()),
    watchPending: (next) => {
      listener = next;
      return () => {
        listener = null;
      };
    },
  };
  sessions.attachSurface(doc, surface);
  world.onFreeze = (frozen) => {
    if (frozen) drop();
  };
  return {
    type(text: string): void {
      typed = text;
      listener?.(true);
    },
    drop,
    open: () => typed,
  };
}

const later = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const last = <T>(list: readonly T[]): T | undefined => list[list.length - 1];
const written = (): string[] => vi.mocked(api.writeDocument).mock.calls.map((call) => call[1]);
const reload = (): Event => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event;
};

beforeEach(async () => {
  vi.useFakeTimers();
  notices.length = 0;
  world.freeze.length = 0;
  world.drain = async () => true;
  world.onFreeze = () => {};
  api = fakeApi();
  sessions = new DocumentSessionCollection(api);
  world.sessions = sessions;
  await sessions.read(DOC);
  unmount = mountCloseGuard({ notify: (message) => notices.push(message) });
});

afterEach(() => {
  unmount();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("la chiusura della finestra", () => {
  describe("ciò che lo stato di vista deve ancora scrivere", () => {
    beforeEach(() => { state.vaultRoot = "/v"; });
    afterEach(() => {
      state.vaultRoot = "";
      world.writing = world.spots = Promise.resolve();
    });

    it("arriva prima che la finestra si chiuda", async () => {
      let write!: () => void;
      world.writing = new Promise((done) => { write = done; });
      writeState("bookmarks", { v: 1 });
      let end: boolean | null = null;
      void world.close!().then((closed) => { end = closed; });
      await vi.advanceTimersByTimeAsync(100);
      expect(end).toBeNull();
      write();
      await vi.advanceTimersByTimeAsync(0);
      expect(end).toBe(true);
      expect(notices).toEqual([]);
    });

    it("se l'host tace lo si dice una volta, e chiudere di nuovo chiude", async () => {
      world.writing = world.spots = new Promise(() => {});
      writeState("bookmarks", { v: 1 });
      const first = world.close!();
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS * 3);
      await expect(first).resolves.toBe(false);
      expect(notices).toEqual([t("state.close_unsaved")]);
      expect(last(world.freeze)).toBe(false);
      const again = world.close!();
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS * 3);
      await expect(again).resolves.toBe(true);
    });

    it("ciò che non risponde più tardi si dice di nuovo, e chi insiste esce", async () => {
      const close = async (): Promise<boolean> => {
        const end = world.close!();
        await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS * 3);
        return end;
      };
      // Un altro vault: la coda di `/v` è ferma dal test di prima.
      state.vaultRoot = "/w";
      let land = () => {};
      world.spots = Promise.resolve();
      world.writing = new Promise((done) => { land = done; });
      writeState("bookmarks", { v: 1 });
      expect(await close()).toBe(false);
      expect(notices).toHaveLength(1);
      // Quella è arrivata, e un'altra no: è un'altra perdita.
      land();
      await vi.advanceTimersByTimeAsync(0);
      world.writing = new Promise(() => {});
      writeState("bookmarks", { v: 2 });
      expect(await close()).toBe(false);
      expect(notices).toHaveLength(2);
      // Una nuova accanto a quella già detta si dice anche lei.
      writeState("layout", { v: 1 });
      expect(await close()).toBe(false);
      expect(notices).toHaveLength(3);
      expect(await close()).toBe(true);
    });

    it("i soli punti di lettura senza risposta si dicono una volta, e poi si esce", async () => {
      world.writing = Promise.resolve();
      world.spots = new Promise(() => {});
      for (const end of [false, true]) {
        const closing = world.close!();
        await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS * 3);
        await expect(closing).resolves.toBe(end);
      }
      expect(notices).toEqual([t("state.close_unsaved")]);
    });
  });

  it("registra la cella aperta prima di fermare gli editor", async () => {
    cell(DOC).type("a,1");
    await expect(world.close!()).resolves.toBe(true);
    expect(written()).toEqual(["a,1"]);
    expect(world.freeze).toEqual([true]);
  });

  it("aspetta una registrazione lenta, e registra ciò che si scrive intanto", async () => {
    let rounds = 0;
    const open = cell(DOC, { commit: async (write) => {
      await later(300);
      write();
      // Una cella nuova si apre appena la prima è registrata.
      if (++rounds === 1) open.type("a,12\nb,3");
    } });
    open.type("a,1");
    const closing = world.close!();
    await vi.advanceTimersByTimeAsync(100);
    expect(world.freeze).toEqual([]);
    open.type("a,12");
    await vi.advanceTimersByTimeAsync(250);
    expect(sessions.text(DOC)).toBe("a,12");
    expect(world.freeze).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(closing).resolves.toBe(true);
    expect(last(written())).toBe("a,12\nb,3");
    expect(world.freeze).toEqual([true]);
  });

  it("una registrazione che non risponde rifiuta la chiusura, e il testo resta aperto", async () => {
    const open = cell(DOC, { commit: () => new Promise(() => {}) });
    open.type("a,1");
    const closing = world.close!();
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS + 1);
    await expect(closing).resolves.toBe(false);
    expect(world.freeze).toEqual([]);
    expect(open.open()).toBe("a,1");
    expect(notices).toEqual([
      t("document.close_failed", { reason: t("document.held", { doc: DOC, reason: t("document.held_leave", { reason: t("document.held_no_answer") }) }) }),
    ]);
  });

  describe("chiudere di nuovo dopo un'attesa scaduta", () => {
    /// Un riquadro con una scrittura in viaggio, che risponde con `land`.
    function flying(id: string) {
      let mark = 0;
      let end: (() => void) | null = null;
      let landing: Promise<void> | null = null;
      const send = (): void => {
        mark += 1;
        landing = new Promise((resolve) => { end = () => { landing = null; resolve(); }; });
      };
      send();
      sessions.attachSurface(DOC, {
        id, sync: () => {},
        inFlight: { any: () => landing !== null, landed: () => landing ?? Promise.resolve(), mark: () => `${mark}` },
      });
      return { send, land: () => end?.() };
    }
    const wait = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms); };
    /// Chiude, lascia passare `ms`, e dice com'è finita (`null` se aspetta).
    async function close(ms: number): Promise<boolean | null> {
      let end: boolean | null = null;
      void world.close!().then((closed) => { end = closed; });
      await wait(ms);
      return end;
    }

    it("la superficie nel frattempo risponde: si registra e si salva nel file", async () => {
      let healthy = false;
      const open = cell(DOC, { commit: (write) => (healthy ? write() : new Promise(() => {})) });
      open.type("a,1");
      expect(await close(HELD_WAIT_MS + 1)).toBe(false);
      healthy = true;
      expect(await close(100)).toBe(true);
      expect(written()).toEqual(["a,1"]);
    });

    it("tace ancora: dopo un'attesa breve il testo che sa dire va in bozza, e si esce", async () => {
      const open = cell(DOC, { commit: () => new Promise(() => {}) });
      open.type("a,1");
      expect(await close(HELD_WAIT_MS + 1)).toBe(false);
      vi.mocked(api.saveDraft).mockClear();
      vi.mocked(api.discardDraft).mockClear();
      open.type("a,1");
      expect(await close(HELD_WAIT_MS + 1)).toBe(false);
      expect(await close(LEAVE_WAIT_MS - 100)).toBeNull();
      await wait(200);
      expect(last(world.freeze)).toBe(true);
      expect(last(vi.mocked(api.saveDraft).mock.calls)![1]).toBe("a,1");
      expect(api.discardDraft).not.toHaveBeenCalled();
      expect(notices).toHaveLength(2);
    });

    it("la bozza lasciata resta anche se il documento aveva altre modifiche", async () => {
      acceptText(sessions, DOC, "a", "altra");
      vi.mocked(api.writeDocument).mockRejectedValueOnce({ kind: "io", message: "disco" });
      const open = cell(DOC, { commit: () => new Promise(() => {}) });
      open.type("a,1");
      await close(HELD_WAIT_MS + 1);
      expect(await close(LEAVE_WAIT_MS + 100)).toBe(true);
      expect(last(vi.mocked(api.saveDraft).mock.calls)![1]).toBe("a,1");
      const dropped = vi.mocked(api.discardDraft).mock.invocationCallOrder;
      const saved = vi.mocked(api.saveDraft).mock.invocationCallOrder;
      expect(last(dropped) ?? 0).toBeLessThan(last(saved)!);
    });

    it("il rifiuto di un altro riquadro non lascia andare una scrittura ancora viva", async () => {
      const slow = flying("uno");
      const open = cell(DOC, { commit: () => { open.drop(); return Promise.reject(new Error("formula non valida")); } });
      open.type("=SOMMA(");
      expect(await close(100)).toBe(false);
      expect(notices[0]).toContain("formula non valida");
      expect(notices[0]).not.toContain(t("document.held_leave", { reason: "formula non valida" }));
      expect(await close(LEAVE_WAIT_MS + 100)).toBeNull();
      slow.land();
      await wait(100);
      expect(last(world.freeze)).toBe(true);
    });

    it("Fub resta aperto dopo averle lasciate: la ricarica chiede ancora", async () => {
      flying("uno");
      expect(await close(HELD_WAIT_MS + 1)).toBe(false);
      world.drain = async () => false;
      expect(await close(LEAVE_WAIT_MS + 100)).toBe(false);
      expect(sessions.writesInFlight()).toBe(true);
      expect(sessions.protectNow()).toEqual([DOC]);
      expect(reload().defaultPrevented).toBe(true);
    });

    it("la ricarica voluta, dopo aver chiuso il vault, non chiede; quella dopo sì", async () => {
      flying("uno");
      expect(reload().defaultPrevented).toBe(true);
      expectReload();
      expect(reload().defaultPrevented).toBe(false);
      expect(reload().defaultPrevented).toBe(true);
    });

    it("una scrittura partita durante l'attesa ha il suo tempo", async () => {
      const slow = flying("uno");
      expect(await close(5_000)).toBeNull();
      slow.send();
      await wait(HELD_WAIT_MS);
      expect(notices).toHaveLength(1);
      expect(notices[0]).not.toContain(t("document.held_leave", { reason: t("document.held_no_answer") }));
      expect(await close(LEAVE_WAIT_MS + 100)).toBeNull();
      await wait(HELD_WAIT_MS);
      expect(notices[1]).toContain(t("document.held_leave", { reason: t("document.held_no_answer") }));
      expect(await close(LEAVE_WAIT_MS + 100)).toBe(true);
    });
  });

  it("una registrazione che fallisce rifiuta la chiusura, e dice la ragione", async () => {
    const open = cell(DOC, { commit: () => Promise.reject(new Error("formula non valida")) });
    open.type("=SOMMA(");
    await expect(world.close!()).resolves.toBe(false);
    expect(world.freeze).toEqual([]);
    expect(open.open()).toBe("=SOMMA(");
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("formula non valida");
  });

  it("un testo che la superficie lascia andare senza scriverlo rifiuta la chiusura", async () => {
    const open = cell(DOC, { commit: () => open.drop() });
    open.type("=SOMMA(");
    await expect(world.close!()).resolves.toBe(false);
    expect(world.freeze).toEqual([]);
    // Il testo non c'è più: l'avviso non dice di controllarlo.
    expect(notices[0]).toContain(t("document.held_lost"));
  });

  it("una cella riaperta e lasciata com'era non ferma la chiusura", async () => {
    const open = cell(DOC, { commit: () => open.drop() });
    open.type(sessions.text(DOC)!);
    await expect(world.close!()).resolves.toBe(true);
    expect(notices).toEqual([]);
  });

  it("col disco che rifiuta basta la bozza; senza nemmeno quella si resta, e si torna a scrivere", async () => {
    vi.mocked(api.writeDocument).mockRejectedValue(new Error("disco pieno"));
    const open = cell(DOC);
    open.type("a,1");
    await expect(world.close!()).resolves.toBe(true);
    expect(last(vi.mocked(api.saveDraft).mock.calls)?.[1]).toBe("a,1");

    vi.mocked(api.saveDraft).mockRejectedValue(new Error("disco pieno"));
    world.freeze.length = 0;
    open.type("a,2");
    await expect(world.close!()).resolves.toBe(false);
    expect(world.freeze).toEqual([true, false]);
    expect(sessions.text(DOC)).toBe("a,2");
    expect(last(notices)).toBe(t("document.close_unprotected", { docs: DOC }));
  });

  it("con due documenti, uno che non si registra ferma tutto e nessuno si blocca", async () => {
    await sessions.read("altro.csv");
    const good = cell("altro.csv");
    const bad = cell(DOC, { commit: () => Promise.reject(new Error("no")) });
    good.type("x");
    bad.type("y");
    await expect(world.close!()).resolves.toBe(false);
    expect(world.freeze).toEqual([]);
    expect(sessions.text("altro.csv")).toBe("x");
    expect(notices[0]).toContain(DOC);
    expect(notices[0]).not.toContain("altro.csv");
  });

  it("un campo aperto scrive prima di chiudere, e un rifiuto ridà il fuoco e dice la ragione", async () => {
    const input = document.body.appendChild(document.createElement("input"));
    input.focus();
    let blurred = 0;
    input.addEventListener("blur", () => { blurred++; });
    let outcome: string | null = "disco pieno";
    let holds = true;
    const stop = declareField({
      name: () => "Nota",
      holds: () => holds,
      text: () => "x",
      commit: async () => {
        await later(100);
        if (outcome) throw new Error(outcome);
        holds = false;
      },
    });
    let closing = world.close!();
    await vi.advanceTimersByTimeAsync(200);
    expect(await closing).toBe(false);
    expect(last(notices)).toContain("disco pieno");
    expect(world.freeze).not.toContain(true);
    expect(document.activeElement).toBe(input);
    outcome = null;
    world.drain = async () => false;
    closing = world.close!();
    await vi.advanceTimersByTimeAsync(200);
    expect(await closing).toBe(false);
    // Chi scrive perdendo il fuoco l'ha perso; restando, torna dov'era.
    expect(blurred).toBe(1);
    expect(document.activeElement).toBe(input);
    stop();
    input.remove();
  });

  it("un campo che non risponde rifiuta la chiusura dopo l'attesa", async () => {
    const stop = declareField({ name: () => "Nota", holds: () => true, text: () => "x", commit: () => new Promise(() => {}) });
    const closing = world.close!();
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS + 10);
    expect(await closing).toBe(false);
    expect(last(notices)).toContain(t("document.held_no_answer"));
    stop();
  });

  it("un campo che finisce proprio allo scadere del tempo non dice che nessuno ha risposto", async () => {
    let text = "uno";
    let saved = "";
    let round = 0;
    const stop = declareField({
      name: () => "Nota",
      holds: () => text !== saved,
      text: () => text,
      commit: async () => {
        const mine = text;
        await later(round++ === 0 ? 12_000 : RECORD_WAIT_MS - 12_000);
        saved = mine;
        if (round === 1) text = "due";
      },
    });
    const closing = world.close!();
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS + 200);
    expect(await closing).toBe(true);
    expect(saved).toBe("due");
    expect(notices).toEqual([]);
    stop();
  });

  it("un campo che dopo una scrittura riuscita tiene ancora lo stesso testo non si riscrive: si resta", async () => {
    const wrote: string[] = [];
    let text = "Archivio/Nuova";
    let next: string | null = null;
    const stop = declareField({
      name: () => `giro ${wrote.length}`,
      holds: () => true,
      text: () => text,
      commit: () => {
        wrote.push(text);
        if (next !== null) { text = next; next = null; }
      },
    });
    const closed = async (): Promise<boolean> => {
      const closing = world.close!();
      await vi.advanceTimersByTimeAsync(100);
      return closing;
    };
    expect(await closed()).toBe(false);
    expect(wrote).toEqual(["Archivio/Nuova"]);
    expect(last(notices)).toContain(t("document.held_again"));
    // Se intanto ci si è scritto altro, quello si scrive.
    wrote.length = 0;
    next = "Archivio/Nuova 2";
    expect(await closed()).toBe(false);
    expect(wrote).toEqual(["Archivio/Nuova", "Archivio/Nuova 2"]);
    stop();
  });

  it("le attese si dividono un tempo solo: superfici e campi lenti non lo sommano", async () => {
    const open = cell(DOC, { commit: async (write) => { await later(HELD_WAIT_MS - 1000); write(); } });
    open.type("a,1");
    const stop = declareField({ name: () => "Nota", holds: () => true, text: () => "x", commit: () => new Promise(() => {}) });
    let outcome: boolean | null = null;
    void world.close!().then((closed) => { outcome = closed; });
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS - 100);
    expect(outcome).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(outcome).toBe(false);
    stop();
  });

  it("la ragione detta con una chiave del catalogo arriva tradotta, e una sconosciuta non arriva grezza", () => {
    expect(heldReason(new Error("document.held_no_answer"))).toBe(t("document.held_no_answer"));
    expect(heldReason(new Error("grid.leap.chiave_che_non_c_e"))).toBe(t("document.held_refused"));
    expect(heldReason(new Error("Il file è di sola lettura."))).toBe("Il file è di sola lettura.");
  });

  it("una finestra di documento che non si svuota ridà la scrittura", async () => {
    world.drain = async () => false;
    world.scopes.length = 0;
    cell(DOC).type("a,1");
    await expect(world.close!()).resolves.toBe(false);
    expect(world.freeze).toEqual([true, false]);
    expect(sessions.text(DOC)).toBe("a,1");
    // Uscendo contano anche le finestre rimaste da un altro vault.
    expect(world.scopes).toEqual(["app"]);
  });
});

describe("la ricarica della pagina", () => {
  it("senza testo scoperto passa senza domande", () => {
    expect(reload().defaultPrevented).toBe(false);
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it("subito dopo una battuta chiede, e la bozza parte in quel momento", async () => {
    acceptText(sessions, DOC, "a,1");
    expect(reload().defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.saveDraft).mock.calls[0]![1]).toBe("a,1");
    // Con la bozza scritta il testo ha la sua copia.
    expect(reload().defaultPrevented).toBe(false);
  });

  it("mette in bozza anche la cella aperta, senza chiuderla", async () => {
    const open = cell(DOC);
    open.type("a,1");
    expect(reload().defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.mocked(api.saveDraft).mock.calls[0]![1]).toBe("a,1");
    expect(open.open()).toBe("a,1");
    expect(reload().defaultPrevented).toBe(false);
  });

  it("continua a chiedere se la bozza non ha il testo tenuto, o se il disco la rifiuta", async () => {
    const open = cell(DOC, { knows: false });
    acceptText(sessions, DOC, "a,1");
    open.type("a,12");
    reload();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.mocked(api.saveDraft).mock.calls[0]![1]).toBe("a,1");
    expect(reload().defaultPrevented).toBe(true);
    open.drop();
    vi.mocked(api.saveDraft).mockRejectedValue(new Error("disco pieno"));
    acceptText(sessions, DOC, "a,3");
    reload();
    await vi.advanceTimersByTimeAsync(0);
    expect(reload().defaultPrevented).toBe(true);
  });

  it("chiede anche per un campo aperto, che una bozza non ce l'ha", () => {
    let holds = true;
    const stop = declareField({ name: () => "Nota", holds: () => holds, text: () => "x", commit: () => { holds = false; } });
    expect(reload().defaultPrevented).toBe(true);
    holds = false;
    expect(reload().defaultPrevented).toBe(false);
    stop();
  });

  it("tolta la guardia non chiede più", () => {
    acceptText(sessions, DOC, "a,1");
    unmount();
    expect(reload().defaultPrevented).toBe(false);
  });
});
