import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Origin } from "../host/contract";
import type { PackageMeta } from "../host/contract-documents";
import {
  createFakeDocumentPackageState,
  fakeDocumentPackageApi,
} from "../host/fake-document-package";
import { DocumentSessionCollection, type DocumentSessionEvent } from "./document-session";
import {
  PACKAGE_CLOSE_WAIT_MS,
  PackageSessions,
  type PackageEngine,
  type PackageSessionEvent,
  type PackageSessionPort,
} from "./document-session-package";
import { HELD_WAIT_MS, LEAVE_WAIT_MS } from "./document-session-held";
import { fakeApi } from "./document-session-test-support";

const DOC = "lettera.docx";
const WATCHER: Origin = { actor: { kind: "watcher" }, batch: null };
const OWN: Origin = { actor: { kind: "user" }, batch: null };
const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
const dec = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/// Il motore finto: il documento è un testo, e serializzarlo dà i suoi byte.
class FakeEngine implements PackageEngine {
  text = "";
  opened: string[] = [];
  serializeMs = 10;
  disposed = false;
  crashed!: () => void;
  /** Quando c'è, la serializzazione aspetta lui. */
  gate: Promise<void> | null = null;

  async open(bytes: Uint8Array, _meta: PackageMeta): Promise<void> {
    this.text = dec(bytes);
    this.opened.push(this.text);
  }

  async serialize(): Promise<{ bytes: Uint8Array; elapsedMs: number }> {
    if (this.gate) await this.gate;
    return { bytes: enc(this.text), elapsedMs: this.serializeMs };
  }

  dispose(): void {
    this.disposed = true;
  }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

function rig(text = "disco", revision = 1) {
  const state = createFakeDocumentPackageState();
  state.files.set(DOC, {
    format: "docx",
    bytes: enc(text),
    revision,
    readonly: null,
    missing: [],
    lang: null,
    body_only: false,
  });
  const fake = fakeDocumentPackageApi(state);
  const port = {
    readPackage: vi.fn(fake.readPackage),
    writePackage: vi.fn(fake.writePackage),
    saveDraft: vi.fn(fake.saveDraft),
    readDraftPackage: vi.fn(fake.readDraftPackage),
    discardDraft: vi.fn(async (id: string, vault?: string | null) => {
      state.drafts.delete(vault ? `${vault}::${id}` : id);
    }),
    documentClosed: vi.fn(async () => {}),
  };
  const engines: FakeEngine[] = [];
  const sessions = new PackageSessions<FakeEngine>({
    port,
    vault: () => null,
    openKey: () => "chiave-1",
    engine: ({ crashed }) => {
      const engine = new FakeEngine();
      engine.crashed = crashed;
      engines.push(engine);
      return engine;
    },
  });
  const events: DocumentSessionEvent[] = [];
  sessions.connect((event) => events.push(event));
  const checked: PackageSessionPort = port;
  void checked;
  return { state, port, engines, sessions, events };
}

type Rig = ReturnType<typeof rig>;

const fileText = (r: Rig): string => dec(r.state.files.get(DOC)!.bytes);
const fileRevision = (r: Rig): number => r.state.files.get(DOC)!.revision;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("la sessione del pacchetto", () => {
  it("apre il file sotto la chiave, pulito e salvato", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    expect(r.port.readPackage).toHaveBeenCalledWith(DOC, "chiave-1");
    expect(lease.engine.opened).toEqual(["disco"]);
    expect(lease.saveState()).toBe("salvato");
    expect(lease.meta()?.format).toBe("docx");
    expect(r.sessions.isDirty(DOC)).toBe(false);
  });

  it("salva dopo una pausa sulla revisione letta, e quella scritta diventa la base", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    lease.engine.text = "disco e ciao";
    lease.edited("a");
    expect(lease.saveState()).toBe("non_salvato");
    await vi.advanceTimersByTimeAsync(399);
    expect(r.port.writePackage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(r.port.writePackage).toHaveBeenCalledTimes(1);
    expect(r.port.writePackage.mock.calls[0]![0]).toEqual({ id: DOC, base: "1", open: "chiave-1", create: false });
    expect(fileText(r)).toBe("disco e ciao");
    expect(lease.saveState()).toBe("salvato");
    expect(r.events).toContainEqual({ kind: "saved", id: DOC });

    lease.engine.text = "secondo";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(r.port.writePackage.mock.calls[1]![0].base).toBe("2");
    expect(fileRevision(r)).toBe(3);
  });

  it("allunga la pausa del salvataggio col tempo della serializzazione, fino a 5 s", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    lease.engine.serializeMs = 300;
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(r.port.writePackage).toHaveBeenCalledTimes(1);
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(1_199);
    expect(r.port.writePackage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.port.writePackage).toHaveBeenCalledTimes(2);
    lease.engine.serializeMs = 2_000;
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(1_200);
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(4_999);
    expect(r.port.writePackage).toHaveBeenCalledTimes(3);
  });

  it("mette in bozza ciò che il salvataggio non ha ancora scritto, e la toglie dopo", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const slow = deferred();
    r.port.writePackage.mockImplementationOnce(async (header, bytes) => {
      await slow.promise;
      return fakeDocumentPackageApi(r.state).writePackage(header, bytes);
    });
    lease.engine.text = "in bozza";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(r.port.saveDraft).toHaveBeenCalledWith(DOC, "1", enc("in bozza"));
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("in bozza");
    slow.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(fileText(r)).toBe("in bozza");
    expect(r.state.drafts.has(DOC)).toBe(false);
    expect(lease.saveState()).toBe("salvato");
  });

  it("una modifica durante la scrittura resta sporca e si salva dopo", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const slow = deferred();
    r.port.writePackage.mockImplementationOnce(async (header, bytes) => {
      await slow.promise;
      return fakeDocumentPackageApi(r.state).writePackage(header, bytes);
    });
    lease.engine.text = "uno";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    lease.engine.text = "uno due";
    lease.edited("a");
    slow.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(fileText(r)).toBe("uno");
    expect(r.sessions.isDirty(DOC)).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    expect(fileText(r)).toBe("uno due");
    expect(r.sessions.isDirty(DOC)).toBe(false);
  });

  it("un conflitto ferma i salvataggi, tiene la bozza, e «Tieni le mie» scrive sopra il disco nuovo", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    // Un'altra app ha riscritto il file: la revisione sul disco non è più 1.
    r.state.files.get(DOC)!.revision = 5;
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(lease.saveState()).toBe("conflitto");
    expect(r.events).toContainEqual(expect.objectContaining({ kind: "save-failed", id: DOC, outcome: "conflitto" }));
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(r.port.writePackage).toHaveBeenCalledTimes(1);

    expect(await r.sessions.resolveConflict(DOC, "mine")).toEqual({ kind: "kept" });
    expect(r.port.writePackage.mock.calls[1]![0].base).toBe("5");
    expect(fileText(r)).toBe("mio");
    expect(lease.saveState()).toBe("salvato");
  });

  it("«Usa disco» riapre il file e lascia le modifiche con la loro bozza", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const seen: PackageSessionEvent[] = [];
    lease.subscribe((event) => seen.push(event));
    r.state.files.get(DOC)!.revision = 5;
    r.state.files.get(DOC)!.bytes = enc("loro");
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(lease.saveState()).toBe("conflitto");

    const outcome = await r.sessions.resolveConflict(DOC, "theirs");
    expect(outcome).toEqual({ kind: "discarded", reload: { kind: "reloaded", text: "", changed: true }, kept: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(lease.engine.text).toBe("loro");
    expect(lease.saveState()).toBe("salvato");
    expect(r.state.drafts.has(DOC)).toBe(false);
    expect(seen).toContainEqual({ kind: "reopened" });
  });

  it("locked e too_large sono un salvataggio fallito, e la bozza tiene il lavoro", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.state.files.get(DOC)!.readonly = "protected";
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(lease.saveState()).toBe("fallito");
    expect(r.events).toContainEqual(expect.objectContaining({ kind: "save-failed", outcome: "fallito" }));
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");
  });

  it("distingue l'eco del proprio salvataggio da un cambio da fuori", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(await r.sessions.handleExternalChange(DOC, OWN)).toEqual({ kind: "echo" });

    // Pulito: il file nuovo si riapre nel motore.
    r.state.files.get(DOC)!.bytes = enc("da fuori");
    r.state.files.get(DOC)!.revision += 1;
    expect(await r.sessions.handleExternalChange(DOC, WATCHER)).toEqual({ kind: "reloaded", text: "", changed: true });
    expect(lease.engine.text).toBe("da fuori");

    // Sporco: si avvisa e non si tocca.
    lease.engine.text = "da fuori e mio";
    lease.edited("a");
    expect(await r.sessions.handleExternalChange(DOC, WATCHER)).toEqual({ kind: "warning", cause: "altra_app" });
    expect(lease.engine.text).toBe("da fuori e mio");
    expect(r.sessions.handleExternalChange("altro.docx", WATCHER)).toBeNull();
  });

  it("all'apertura una bozza della revisione sul disco torna, sporca, e si salva", async () => {
    const r = rig();
    r.state.drafts.set(DOC, { base: "1", at: "0", bytes: enc("non salvato") });
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    expect(lease.engine.opened).toEqual(["non salvato"]);
    expect(lease.notice()).toBe("recovered");
    expect(lease.saveState()).toBe("non_salvato");
    await vi.advanceTimersByTimeAsync(400);
    expect(fileText(r)).toBe("non salvato");
    expect(r.state.drafts.has(DOC)).toBe(false);
  });

  it("una bozza di un'altra revisione resta da parte e la sessione lo dice", async () => {
    const r = rig("disco", 3);
    r.state.drafts.set(DOC, { base: "1", at: "0", bytes: enc("vecchia") });
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    expect(lease.engine.opened).toEqual(["disco"]);
    expect(lease.notice()).toBe("draft-kept");
    expect(lease.saveState()).toBe("salvato");
    expect(r.state.drafts.has(DOC)).toBe(true);
  });

  it("il motore caduto riapre l'ultima copia: la bozza della base se c'è, e lo dice", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const seen: PackageSessionEvent[] = [];
    lease.subscribe((event) => seen.push(event));
    r.port.writePackage.mockRejectedValue(new Error("disco lento"));
    lease.engine.text = "in bozza";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("in bozza");
    r.port.writePackage.mockImplementation(fakeDocumentPackageApi(r.state).writePackage);

    lease.engine.text = "";
    lease.engine.crashed();
    await vi.advanceTimersByTimeAsync(0);
    expect(lease.engine.text).toBe("in bozza");
    expect(lease.notice()).toBe("crashed");
    expect(seen).toContainEqual({ kind: "reopened", moved: true });
    expect(lease.saveState()).toBe("non_salvato");
    await vi.advanceTimersByTimeAsync(400);
    expect(fileText(r)).toBe("in bozza");
  });

  it("un comando ancora in viaggio conta come una modifica, finché non finisce", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const landed = lease.command();
    expect(lease.saveState()).toBe("non_salvato");
    expect(r.sessions.dirtyIds()).toEqual([DOC]);
    expect(r.sessions.protectNow()).toEqual([DOC]);
    landed();
    landed();
    // Non ha cambiato niente: si torna puliti, senza scrivere.
    expect(lease.saveState()).toBe("salvato");
    expect(r.sessions.protectNow()).toEqual([]);
    expect(r.port.writePackage).not.toHaveBeenCalled();
  });

  it("un cambio sul disco aspetta i comandi in viaggio, e non rilegge sotto di loro", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const landed = lease.command();
    const change = r.sessions.handleExternalChange(DOC, WATCHER)!;
    await vi.advanceTimersByTimeAsync(10);
    expect(lease.engine.opened).toEqual(["disco"]);
    lease.engine.text = "disco e ciao";
    lease.edited("a");
    landed();
    expect(await change).toEqual({ kind: "warning", cause: "altra_app" });
    expect(lease.engine.opened).toEqual(["disco"]);
  });

  it("un comando in viaggio che non cambia niente non lascia a schermo il file di prima", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const landed = lease.command();
    r.state.files.get(DOC)!.bytes = enc("da fuori");
    const change = r.sessions.handleExternalChange(DOC, WATCHER)!;
    await vi.advanceTimersByTimeAsync(10);
    landed();
    expect(await change).toMatchObject({ kind: "reloaded" });
    expect(lease.engine.text).toBe("da fuori");
  });

  it("chi chiude chiede al motore solo i byte: a salvare, una volta, è chi salva", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    // Il rifiuto manda il lavoro in bozza, e il motore ci mette un po' a darla.
    r.port.writePackage.mockImplementation(async () => {
      lease.engine.gate = new Promise((done) => setTimeout(done, 20));
      throw new Error("disco pieno");
    });
    lease.engine.text = "disco e ciao";
    lease.edited("a");
    const recorded = r.sessions.recordHeld(DOC);
    await vi.advanceTimersByTimeAsync(200);
    expect(await recorded).toEqual([]);
    expect(r.port.writePackage).not.toHaveBeenCalled();
    void r.sessions.flush(DOC);
    await vi.advanceTimersByTimeAsync(200);
    expect(r.port.writePackage).toHaveBeenCalledTimes(1);
    expect(lease.saveState()).toBe("fallito");
  });

  it("la bozza di ciò che si scrive durante un salvataggio passa alla revisione nuova: un guasto la riprende", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const slow = deferred();
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    r.port.writePackage.mockImplementationOnce(async (header, bytes) => {
      await slow.promise;
      return fakeDocumentPackageApi(r.state).writePackage(header, bytes);
    });
    lease.engine.text = "uno";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    lease.engine.text = "uno due";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("uno due");
    // Il primo salvataggio arriva, il secondo no.
    slow.resolve();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fileText(r)).toBe("uno");

    lease.engine.text = "";
    lease.engine.crashed();
    await vi.advanceTimersByTimeAsync(0);
    expect(lease.engine.text).toBe("uno due");
  });

  it("una bozza in volo mentre il salvataggio arriva si rifà sulla revisione nuova", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const slowFile = deferred();
    const slowDraft = deferred();
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    r.port.writePackage.mockImplementationOnce(async (header, bytes) => {
      await slowFile.promise;
      return fakeDocumentPackageApi(r.state).writePackage(header, bytes);
    });
    r.port.saveDraft.mockImplementationOnce(async (...args) => {
      await slowDraft.promise;
      return fakeDocumentPackageApi(r.state).saveDraft(...args);
    });
    lease.engine.text = "uno";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    lease.engine.text = "uno due";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(700);
    expect(r.port.saveDraft).toHaveBeenCalledTimes(1);
    slowFile.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(fileText(r)).toBe("uno");
    slowDraft.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state.drafts.get(DOC)!.base).toBe(String(fileRevision(r)));
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("uno due");
    expect(r.sessions.protectNow()).toEqual([]);
  });

  it("un guasto durante la serializzazione non è un salvataggio fallito", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const gate = deferred();
    lease.engine.gate = gate.promise.then(() => {
      throw new Error("trap");
    });
    lease.engine.text = "perso";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    lease.engine.crashed();
    gate.resolve();
    lease.engine.gate = null;
    await vi.advanceTimersByTimeAsync(0);
    expect(r.events.some((event) => event.kind === "save-failed")).toBe(false);
    expect(lease.engine.text).toBe("disco");
    expect(lease.notice()).toBe("crashed");
    expect(lease.saveState()).toBe("salvato");
  });

  it("due riquadri condividono motore e salvataggio; l'ultimo che esce salva e chiude", async () => {
    const r = rig();
    const a = r.sessions.acquire(DOC);
    const b = r.sessions.acquire(DOC);
    await a.ready;
    expect(b.engine).toBe(a.engine);
    expect(r.engines).toHaveLength(1);
    const seenByB: PackageSessionEvent[] = [];
    b.subscribe((event) => seenByB.push(event));
    a.engine.text = "da a";
    a.edited("a");
    expect(seenByB).toContainEqual({ kind: "edited", pane: "a" });
    a.release();
    a.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.engine.disposed).toBe(false);
    expect(r.sessions.has(DOC)).toBe(true);
    b.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(fileText(r)).toBe("da a");
    expect(a.engine.disposed).toBe(true);
    expect(r.port.documentClosed).toHaveBeenCalledWith("chiave-1", null);
    expect(r.sessions.has(DOC)).toBe(false);
  });

  it("chi chiude senza riuscire a salvare lascia la bozza, con un tetto all'attesa", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.port.writePackage.mockImplementation(() => new Promise(() => {}));
    lease.engine.text = "appeso";
    lease.edited("a");
    lease.release();
    await vi.advanceTimersByTimeAsync(PACKAGE_CLOSE_WAIT_MS);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("appeso");
    expect(lease.engine.disposed).toBe(true);
  });

  it("chi chiude con un motore muto non lo aspetta per sempre: sessione, motore e chiave si chiudono", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    lease.engine.gate = new Promise(() => {});
    lease.engine.text = "muto";
    lease.edited("a");
    lease.release();
    await vi.advanceTimersByTimeAsync(PACKAGE_CLOSE_WAIT_MS + HELD_WAIT_MS + 1_000);
    expect(lease.engine.disposed).toBe(true);
    expect(r.port.documentClosed).toHaveBeenCalledTimes(1);
    expect(r.sessions.has(DOC)).toBe(false);
  });

  it("in conflitto e caduto, senza copia in memoria: si riapre la bozza, e il conflitto resta", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.state.files.set(DOC, { ...r.state.files.get(DOC)!, revision: 5, bytes: enc("loro") });
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(lease.saveState()).toBe("conflitto");
    lease.engine.crashed();
    await vi.advanceTimersByTimeAsync(10);
    expect(lease.engine.text).toBe("mio");
    expect(lease.saveState()).toBe("conflitto");
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fileText(r)).toBe("loro");
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");
  });

  it("chi chiude con un comando ancora in viaggio su un documento pulito lo aspetta, e la lettera va nel file", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const done = lease.command();
    lease.release();
    await vi.advanceTimersByTimeAsync(200);
    expect(lease.engine.disposed).toBe(false);
    lease.engine.text = "disco e lettera";
    lease.edited("a");
    done();
    await vi.advanceTimersByTimeAsync(0);
    expect(fileText(r)).toBe("disco e lettera");
    expect(lease.engine.disposed).toBe(true);
    expect(r.sessions.has(DOC)).toBe(false);
  });

  it("un comando dato mentre chi chiude salva si aspetta anche lui", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const slow = deferred();
    r.port.writePackage.mockImplementationOnce(async (header, bytes) => {
      await slow.promise;
      return fakeDocumentPackageApi(r.state).writePackage(header, bytes);
    });
    lease.engine.text = "uno";
    lease.edited("a");
    lease.release();
    await vi.advanceTimersByTimeAsync(0);
    const done = lease.command();
    slow.resolve();
    await vi.advanceTimersByTimeAsync(100);
    expect(lease.engine.disposed).toBe(false);
    lease.engine.text = "uno due";
    lease.edited("a");
    done();
    await vi.advanceTimersByTimeAsync(0);
    expect(fileText(r)).toBe("uno due");
    expect(lease.engine.disposed).toBe(true);
  });

  it("un comando che non torna non tiene aperta la sessione oltre il tetto di chi chiude", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    lease.command();
    lease.release();
    await vi.advanceTimersByTimeAsync(PACKAGE_CLOSE_WAIT_MS - 1);
    expect(lease.engine.disposed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(lease.engine.disposed).toBe(true);
    expect(r.sessions.has(DOC)).toBe(false);
  });

  it("un comando rimasto fuori da chi chiude si dice: né il file né la bozza lo hanno", async () => {
    const r = rig();
    const failed: DocumentSessionEvent[] = [];
    r.sessions.connect((event) => { if (event.kind === "save-failed") failed.push(event); });
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    lease.command();
    lease.release();
    await vi.advanceTimersByTimeAsync(PACKAGE_CLOSE_WAIT_MS - 1);
    expect(failed).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(failed).toEqual([expect.objectContaining({ id: DOC, outcome: "fallito" })]);
  });

  it("un riquadro che arriva mentre l'ultimo chiude trova la sessione ancora aperta", async () => {
    const r = rig();
    const a = r.sessions.acquire(DOC);
    await a.ready;
    a.engine.text = "mio";
    a.edited("a");
    a.release();
    const b = r.sessions.acquire(DOC);
    await vi.advanceTimersByTimeAsync(0);
    expect(b.engine).toBe(a.engine);
    expect(a.engine.disposed).toBe(false);
    expect(r.sessions.has(DOC)).toBe(true);
    b.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.engine.disposed).toBe(true);
  });

  it("la rinomina sposta la sessione, e il salvataggio scrive col nome nuovo", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const record = r.state.files.get(DOC)!;
    r.state.files.delete(DOC);
    r.state.files.set("nuovo.docx", record);
    r.sessions.rename(DOC, "nuovo.docx");
    lease.engine.text = "rinominato";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(r.port.writePackage.mock.calls[0]![0].id).toBe("nuovo.docx");
    expect(dec(record.bytes)).toBe("rinominato");
  });

  it.each(["prima", "dopo"])("rinominato con la scrittura in volo, il testo va al nome nuovo (la risposta arriva %s della rinomina)", async (order) => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const gate = deferred();
    const write = r.port.writePackage.getMockImplementation()!;
    r.port.writePackage.mockImplementationOnce(async (header, bytes) => {
      await gate.promise;
      return write(header, bytes);
    });
    lease.engine.text = "in volo";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(r.port.writePackage).toHaveBeenCalledTimes(1);

    const record = r.state.files.get(DOC)!;
    r.state.files.delete(DOC);
    r.state.files.set("nuovo.docx", record);
    if (order === "prima") {
      gate.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(lease.saveState()).not.toBe("salvato");
      r.sessions.rename(DOC, "nuovo.docx");
    } else {
      r.sessions.rename(DOC, "nuovo.docx");
      gate.resolve();
    }
    await vi.advanceTimersByTimeAsync(400);
    expect(dec(record.bytes)).toBe("in volo");
    expect(lease.saveState()).toBe("salvato");
    expect(r.port.writePackage.mock.calls.map(([header]) => header.id)).toEqual([DOC, "nuovo.docx"]);
  });

  it("un file che non si apre lo dice, e «Riprova» lo apre quando è tornato buono", async () => {
    const r = rig();
    const good = r.state.files.get(DOC)!;
    r.state.files.delete(DOC);
    const lease = r.sessions.acquire(DOC);
    const told: PackageSessionEvent[] = [];
    lease.subscribe((event) => told.push(event));
    await expect(lease.ready).rejects.toMatchObject({ detail: { kind: "unreadable_package" } });
    expect(lease.error()).toMatchObject({ detail: { kind: "unreadable_package" } });
    expect(told).toEqual([{ kind: "failed", error: lease.error() }]);

    // Ancora rotto: torna a caricare e lo ridice.
    await expect(lease.retry()).rejects.toMatchObject({ detail: { kind: "unreadable_package" } });
    expect(told.map((event) => event.kind)).toEqual(["failed", "opening", "failed"]);

    r.state.files.set(DOC, good);
    await lease.retry();
    expect(lease.error()).toBeNull();
    expect(lease.engine.text).toBe("disco");
    expect(lease.notice()).toBeNull();
    expect(told.map((event) => event.kind)).toEqual(["failed", "opening", "failed", "opening", "reopened", "state"]);
    // Aperto, «Riprova» non rilegge niente, e il documento si salva come sempre.
    const reads = r.port.readPackage.mock.calls.length;
    await lease.retry();
    expect(r.port.readPackage.mock.calls.length).toBe(reads);
    lease.engine.text = "scritto";
    lease.edited("a");
    await r.sessions.flush(DOC);
    expect(fileText(r)).toBe("scritto");
  });

  it("un file rotto riparato sul disco si riapre da sé, con la sua bozza", async () => {
    const r = rig();
    const good = r.state.files.get(DOC)!;
    r.state.files.delete(DOC);
    const lease = r.sessions.acquire(DOC);
    await lease.ready.catch(() => {});
    await expect(r.sessions.handleExternalChange(DOC, WATCHER)).resolves.toEqual({ kind: "unavailable" });
    r.state.files.set(DOC, good);
    await r.port.saveDraft(DOC, "1", enc("bozza"));
    await expect(r.sessions.handleExternalChange(DOC, WATCHER)).resolves.toMatchObject({ kind: "reloaded", changed: true });
    expect(lease.engine.text).toBe("bozza");
    expect(lease.notice()).toBe("recovered");
    expect(r.sessions.isDirty(DOC)).toBe(true);
  });

  it("una rilettura che non legge il file lascia il documento di prima", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.state.files.delete(DOC);
    await expect(r.sessions.handleExternalChange(DOC, WATCHER)).resolves.toEqual({ kind: "unavailable" });
    expect(lease.error()).toBeNull();
    expect(lease.engine.text).toBe("disco");
  });

  it("il motore caduto che non si riapre è un documento che non si apre, e la bozza resta", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    lease.engine.text = "lavoro";
    lease.edited("a");
    await r.port.saveDraft(DOC, "1", enc("lavoro"));
    const good = r.state.files.get(DOC)!;
    r.state.files.delete(DOC);
    const told: PackageSessionEvent[] = [];
    lease.subscribe((event) => told.push(event));
    lease.engine.crashed();
    await vi.advanceTimersByTimeAsync(0);
    expect(told.map((event) => event.kind)).toContain("failed");
    // Niente da salvare dal motore vuoto: il file e la bozza non si toccano.
    const writes = r.port.writePackage.mock.calls.length;
    expect(await r.sessions.flush(DOC)).toBe(true);
    expect(r.port.writePackage.mock.calls.length).toBe(writes);
    r.state.files.set(DOC, good);
    await lease.retry();
    expect(lease.engine.text).toBe("lavoro");
    expect(r.sessions.isDirty(DOC)).toBe(true);
  });

  it("il file sparito ferma i salvataggi e mette in bozza ciò che non era salvato", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    lease.engine.text = "orfano";
    lease.edited("a");
    expect(await r.sessions.removed(DOC)).toEqual({ kind: "removed", dirty: true });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(r.port.writePackage).not.toHaveBeenCalled();
    expect(lease.saveState()).toBe("fallito");
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("orfano");
  });

  describe("il file sparito mentre il motore deve ancora qualcosa", () => {
    /// L'esito della rimozione, chiesto adesso: `now` è `null` finché si aspetta.
    async function removing(r: Rig) {
      const end: { now: unknown } = { now: null };
      void Promise.resolve(r.sessions.removed(DOC)).then((outcome) => { end.now = outcome; });
      await vi.advanceTimersByTimeAsync(0);
      return end;
    }
    async function writing() {
      const r = rig();
      const lease = r.sessions.acquire(DOC);
      await lease.ready;
      return { r, lease };
    }

    it("un comando che non torna: dopo due secondi si dice che l'ultima modifica manca", async () => {
      const { r, lease } = await writing();
      lease.command();
      const end = await removing(r);
      expect(end.now).toBeNull();
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS);
      expect(end.now).toEqual({ kind: "removed", dirty: true, lost: true });
    });

    it("i byte che non arrivano: la bozza non c'è, e si dice", async () => {
      const { r, lease } = await writing();
      lease.engine.text = "orfano";
      lease.edited("a");
      lease.engine.gate = new Promise(() => {});
      const end = await removing(r);
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS);
      expect(end.now).toEqual({ kind: "removed", dirty: true, lost: true });
      expect(r.state.drafts.has(DOC)).toBe(false);
    });

    it("lento: ciò che arriva in tempo è nella bozza, e non manca niente", async () => {
      const { r, lease } = await writing();
      const done = lease.command();
      const end = await removing(r);
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS / 2);
      lease.engine.text = "orfano";
      lease.edited("a");
      done();
      await vi.advanceTimersByTimeAsync(0);
      expect(end.now).toEqual({ kind: "removed", dirty: true });
      expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("orfano");
    });

    it("il disco rifiuta la bozza: manca anche se il motore ha risposto", async () => {
      const { r, lease } = await writing();
      r.port.saveDraft.mockRejectedValue(new Error("disco pieno"));
      lease.engine.text = "orfano";
      lease.edited("a");
      expect((await removing(r)).now).toEqual({ kind: "removed", dirty: true, lost: true });
    });

    it("pulito, o già tutto in bozza: la risposta è subito quella", async () => {
      const { r, lease } = await writing();
      expect(r.sessions.removed("altro.docx")).toBeNull();
      r.port.writePackage.mockImplementation(() => new Promise(() => {}));
      lease.engine.text = "orfano";
      lease.edited("a");
      await vi.advanceTimersByTimeAsync(1_000);
      lease.engine.gate = new Promise(() => {});
      expect(r.sessions.removed(DOC)).toEqual({ kind: "removed", dirty: true });
    });
  });
});

describe("la collezione delle sessioni con le sessioni del pacchetto", () => {
  it("dice sporco, stato e riepilogo anche per il pacchetto, e passa i suoi eventi", async () => {
    const r = rig();
    const collection = new DocumentSessionCollection(fakeApi(), () => null);
    collection.attachPackages(r.sessions);
    const events: DocumentSessionEvent[] = [];
    collection.subscribe((event) => {
      events.push(event);
    });
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    lease.engine.text = "mio";
    lease.edited("a");
    expect(collection.isDirty(DOC)).toBe(true);
    expect(collection.dirtyIds()).toEqual([DOC]);
    expect(collection.saveState(DOC)).toBe("non_salvato");
    expect(collection.saveSummary()).toEqual({ state: "non_salvato", count: 1 });
    expect(events).toContainEqual({ kind: "changed", id: DOC });

    expect(await collection.flushPendingSave()).toEqual([]);
    expect(fileText(r)).toBe("mio");
    expect(events).toContainEqual({ kind: "saved", id: DOC });
    expect(await collection.handleExternalChange(DOC, OWN)).toEqual({ kind: "echo" });
    expect(await collection.handleExternalChange("altro.docx", WATCHER)).toEqual({ kind: "untracked" });
  });

  describe("cancellato da qui", () => {
    async function dirtyLetter() {
      const r = rig();
      const collection = new DocumentSessionCollection(fakeApi(), () => null);
      collection.attachPackages(r.sessions);
      const lease = r.sessions.acquire(DOC);
      await lease.ready;
      lease.engine.text = "mio";
      lease.edited("a");
      const kinds = () => r.events.filter((event) => event.kind === "deletion-changed").map((event) => event.pending);
      return { r, collection, lease, kinds };
    }

    it("mentre la persona conferma niente si scrive; annullando si salva", async () => {
      const { r, collection, lease, kinds } = await dirtyLetter();
      r.sessions.connect((event) => r.events.push(event));
      expect(collection.beginDeletion(DOC)).toBe(true);
      expect(collection.beginDeletion(DOC)).toBe(false);
      expect(collection.isDeletionPending(DOC)).toBe(true);
      lease.engine.text = "mio e poi";
      lease.edited("a");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await collection.flushPendingSave()).toEqual([DOC]);
      expect(r.port.writePackage).not.toHaveBeenCalled();
      expect(r.port.saveDraft).not.toHaveBeenCalled();
      collection.cancelDeletion(DOC);
      expect(collection.isDeletionPending(DOC)).toBe(false);
      expect(kinds()).toEqual([true, false]);
      await vi.advanceTimersByTimeAsync(400);
      expect(fileText(r)).toBe("mio e poi");
    });

    it("riuscita, il lavoro non salvato se ne va col file e il nome è libero", async () => {
      const { r, collection, lease } = await dirtyLetter();
      await vi.advanceTimersByTimeAsync(0);
      await r.port.saveDraft(DOC, "1", enc("bozza di prima"));
      r.port.saveDraft.mockClear();
      collection.beginDeletion(DOC);
      const result = await collection.delete(DOC, async (id) => {
        r.state.files.delete(id);
        // La notizia dell'host arriva prima della risposta.
        collection.handleExternalRemoval(id);
      });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(result).toEqual({ kind: "deleted", dirty: true });
      expect(r.port.writePackage).not.toHaveBeenCalled();
      expect(r.port.saveDraft).not.toHaveBeenCalled();
      expect(r.state.drafts.has(DOC)).toBe(false);
      expect(lease.gone()).toBe(true);
      expect(r.sessions.has(DOC)).toBe(false);
      lease.release();
      await vi.advanceTimersByTimeAsync(0);
      expect(lease.engine.disposed).toBe(true);
    });

    it("fallita, si torna a scrivere e a salvare", async () => {
      const { r, collection, lease } = await dirtyLetter();
      collection.beginDeletion(DOC);
      await expect(collection.delete(DOC, async () => { throw new Error("cestino pieno"); })).rejects.toThrow("cestino pieno");
      expect(collection.isDeletionPending(DOC)).toBe(false);
      expect(lease.gone()).toBe(false);
      await vi.advanceTimersByTimeAsync(400);
      expect(fileText(r)).toBe("mio");
    });

    it("aspetta la scrittura in volo, che non rimette il file dopo", async () => {
      const { r, collection, lease } = await dirtyLetter();
      const gate = deferred();
      lease.engine.gate = gate.promise;
      const flushed = collection.flushPendingSave();
      await vi.advanceTimersByTimeAsync(0);
      const run = vi.fn(async (id: string) => void r.state.files.delete(id));
      const deleted = collection.delete(DOC, run);
      await vi.advanceTimersByTimeAsync(0);
      expect(run).not.toHaveBeenCalled();
      gate.resolve();
      await deleted;
      await flushed;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(r.state.files.has(DOC)).toBe(false);
    });

    it("rinominato o senza più riquadri mentre si conferma, annullando il lavoro si salva", async () => {
      const { r, collection, lease } = await dirtyLetter();
      collection.beginDeletion(DOC);
      r.state.files.set("nuova.docx", r.state.files.get(DOC)!);
      r.state.files.delete(DOC);
      r.sessions.rename(DOC, "nuova.docx");
      lease.release();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(lease.engine.disposed).toBe(false);
      collection.cancelDeletion(DOC);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(dec(r.state.files.get("nuova.docx")!.bytes)).toBe("mio");
      expect(lease.engine.disposed).toBe(true);
    });

    it("sparito da fuori mentre si conferma, annullando il lavoro resta in bozza", async () => {
      const { r, collection } = await dirtyLetter();
      collection.beginDeletion(DOC);
      r.state.files.delete(DOC);
      collection.handleExternalRemoval(DOC);
      collection.cancelDeletion(DOC);
      await vi.advanceTimersByTimeAsync(0);
      expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");
    });
  });

  it("prima di chiudere l'app salva, e dice ciò che resta senza copia", async () => {
    const r = rig();
    const collection = new DocumentSessionCollection(fakeApi(), () => null);
    collection.attachPackages(r.sessions);
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    r.port.saveDraft.mockRejectedValue(new Error("disco pieno"));
    lease.engine.text = "mio";
    lease.edited("a");
    expect(await collection.flushBeforeClose()).toEqual([DOC]);
    r.port.saveDraft.mockImplementation(fakeDocumentPackageApi(r.state).saveDraft);
    expect(await collection.flushBeforeClose()).toEqual([]);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");
  });

  it("la pagina che sta per sparire: ciò che non è in bozza si dice, e la bozza parte subito", async () => {
    const r = rig();
    const collection = new DocumentSessionCollection(fakeApi(), () => null);
    collection.attachPackages(r.sessions);
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    expect(collection.protectNow()).toEqual([]);
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    lease.engine.text = "mio";
    lease.edited("a");
    expect(collection.protectNow()).toEqual([DOC]);
    await vi.advanceTimersByTimeAsync(20);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");
    expect(collection.protectNow()).toEqual([]);
  });

  it("una bozza che non si scrive si dice una volta, e di nuovo quando torna", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = rig();
    const collection = new DocumentSessionCollection(fakeApi(), () => null);
    collection.attachPackages(r.sessions);
    const said: DocumentSessionEvent[] = [];
    collection.subscribe((event) => {
      if (event.kind.startsWith("draft-")) said.push(event);
    });
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.port.writePackage.mockImplementation(() => new Promise(() => {}));
    r.port.saveDraft.mockRejectedValueOnce(new Error("disco pieno")).mockRejectedValueOnce(new Error("disco pieno"));
    for (const text of ["uno", "due"]) {
      lease.engine.text = text;
      lease.edited("a");
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(said).toEqual([{ kind: "draft-blind", id: DOC }]);
    expect(collection.isDraftBlind()).toBe(true);
    for (const text of ["tre", "quattro"]) {
      lease.engine.text = text;
      lease.edited("a");
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(said).toEqual([{ kind: "draft-blind", id: DOC }, { kind: "draft-restored", id: DOC }]);
    expect(collection.isDraftBlind()).toBe(false);
    warn.mockRestore();
  });

  describe("una nota e un documento, e la bozza del documento non si scrive", () => {
    async function blind() {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const r = rig();
      const api = fakeApi();
      const collection = new DocumentSessionCollection(api, () => null);
      collection.attachPackages(r.sessions);
      const said: DocumentSessionEvent[] = [];
      collection.subscribe((event) => {
        if (event.kind.startsWith("draft-")) said.push(event);
      });
      const lease = r.sessions.acquire(DOC);
      await lease.ready;
      const written = r.port.writePackage.getMockImplementation();
      r.port.writePackage.mockImplementation(() => new Promise(() => {}));
      r.port.saveDraft.mockRejectedValueOnce(new Error("disco pieno"));
      lease.engine.text = "uno";
      lease.edited("a");
      await vi.advanceTimersByTimeAsync(1_000);
      expect(said).toEqual([{ kind: "draft-blind", id: DOC }]);
      warn.mockRestore();
      const note = async (text: string) => {
        collection.restore("Nota.md", text, { kind: "descends_from", value: "r" });
        await collection.flushDraft("Nota.md");
      };
      return { r, api, collection, said, lease, note, written };
    }

    it("la bozza riuscita della nota non ritira l'avviso; quella del documento sì", async () => {
      const { api, collection, said, lease, note } = await blind();
      await note("testo");
      expect(api.saveDraft).toHaveBeenCalled();
      expect(said).toHaveLength(1);
      expect(collection.isDraftBlind()).toBe(true);
      lease.engine.text = "due";
      lease.edited("a");
      await vi.advanceTimersByTimeAsync(1_000);
      expect(said.slice(1)).toEqual([{ kind: "draft-restored", id: DOC }]);
      expect(collection.isDraftBlind()).toBe(false);
    });

    it("segue la rinomina, e se ne va quando il documento si chiude", async () => {
      const { collection, note } = await blind();
      collection.rename(DOC, "nuovo.docx");
      await note("testo");
      expect(collection.isDraftBlind()).toBe(true);
      collection.closeAll();
      expect(collection.isDraftBlind()).toBe(false);
    });
  });

  describe("una rinomina sul nome di un altro documento aperto", () => {
    async function two() {
      const r = rig();
      r.state.files.set("altro.docx", { ...r.state.files.get(DOC)!, bytes: enc("altro") });
      const api = fakeApi();
      const collection = new DocumentSessionCollection(api, () => null);
      collection.attachPackages(r.sessions);
      const a = r.sessions.acquire(DOC);
      const b = r.sessions.acquire("altro.docx");
      await a.ready;
      await b.ready;
      return { r, api, collection, a, b };
    }

    it("pacchetto su pacchetto: è una collisione, e ognuno resta col suo nome", async () => {
      const { r, collection, a, b } = await two();
      expect(collection.rename(DOC, "altro.docx")).toEqual({ kind: "collision", from: DOC, to: "altro.docx" });
      expect([a.id(), b.id()]).toEqual([DOC, "altro.docx"]);
      b.engine.text = "altro ancora";
      b.edited("b");
      expect(await collection.flushPendingSave()).toEqual([]);
      expect(dec(r.state.files.get("altro.docx")!.bytes)).toBe("altro ancora");
      expect(fileText(r)).toBe("disco");
    });

    it("pacchetto su testo e testo su pacchetto: la stessa regola", async () => {
      const { collection, a, b } = await two();
      await collection.read("nota.md");
      expect(collection.rename(DOC, "nota.md")).toEqual({ kind: "collision", from: DOC, to: "nota.md" });
      expect(collection.rename("nota.md", "altro.docx")).toEqual({ kind: "collision", from: "nota.md", to: "altro.docx" });
      expect([a.id(), b.id()]).toEqual([DOC, "altro.docx"]);
      expect(collection.text("nota.md")).toBe("nota.md: disco");
    });

    it("il nome di un documento sparito è libero, anche se un riquadro lo mostra ancora", async () => {
      const { r, collection, a, b } = await two();
      r.state.files.delete("altro.docx");
      await collection.handleExternalRemoval("altro.docx");
      expect(collection.rename(DOC, "altro.docx")).toEqual({ kind: "renamed", from: DOC, to: "altro.docx" });
      b.release();
      await vi.advanceTimersByTimeAsync(0);
      expect(a.id()).toBe("altro.docx");
      expect(r.sessions.has("altro.docx")).toBe(true);
    });
  });

  it("persi degli eventi, anche un documento del pacchetto si rilegge, se è pulito", async () => {
    const r = rig();
    const collection = new DocumentSessionCollection(fakeApi(), () => null);
    collection.attachPackages(r.sessions);
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    // Uguale a prima: il motore resta com'è, con la sua storia.
    expect(await collection.reloadIfClean(DOC)).toEqual({ kind: "reloaded", text: "", changed: false });
    expect(lease.engine.opened).toEqual(["disco"]);
    r.state.files.set(DOC, { ...r.state.files.get(DOC)!, revision: 5, bytes: enc("loro") });
    expect(await collection.reloadIfClean(DOC)).toEqual({ kind: "reloaded", text: "", changed: true });
    expect(lease.engine.text).toBe("loro");
    lease.engine.text = "mio";
    lease.edited("a");
    r.state.files.set(DOC, { ...r.state.files.get(DOC)!, revision: 6, bytes: enc("altri") });
    expect(await collection.reloadIfClean(DOC)).toEqual({ kind: "dirty" });
    expect(lease.engine.text).toBe("mio");
  });

  it("una copia è un documento nuovo, e non prende il posto di uno che c'è", async () => {
    const r = rig();
    await r.sessions.createCopy("copia.docx", enc("tradotto"));
    expect(r.port.writePackage.mock.calls[0]![0]).toEqual({ id: "copia.docx", base: "0", open: "chiave-1", create: true });
    expect(dec(r.state.files.get("copia.docx")!.bytes)).toBe("tradotto");
    await expect(r.sessions.createCopy(DOC, enc("altro"))).rejects.toThrow();
    expect(fileText(r)).toBe("disco");
  });

  it("segue la rinomina, risolve il conflitto e chiude tutto col cambio di vault", async () => {
    const r = rig();
    const collection = new DocumentSessionCollection(fakeApi(), () => null);
    collection.attachPackages(r.sessions);
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    expect(collection.rename(DOC, "nuovo.docx")).toEqual({ kind: "renamed", from: DOC, to: "nuovo.docx" });
    expect(r.sessions.has("nuovo.docx")).toBe(true);
    expect(await collection.resolveConflict("nuovo.docx", "mine")).toEqual({ kind: "none" });
    lease.engine.text = "mio";
    lease.edited("a");
    expect(collection.closeAll()).toEqual(["nuovo.docx"]);
    expect(lease.engine.disposed).toBe(true);
    expect(r.port.documentClosed).toHaveBeenCalledWith("chiave-1", null);
  });
});
