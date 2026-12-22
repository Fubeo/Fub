// Il motore di un documento cade: si riparte dall'ultima copia, e la battitura
// che aveva già eseguito dopo quella copia torna, nell'ordine e una volta sola.
// La sessione e `DocEngine` sono veri, il worker è finto. Che le posizioni
// reggano nel motore vero lo prova `guasto.motore.test.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Origin } from "../../host/contract";
import { createFakeDocumentPackageState, fakeDocumentPackageApi, rewritePackage } from "../../host/fake-document-package";
import { PackageSessions } from "../../state/document-session-package";
import { createFakeDocWorker, type FakeDocWorker } from "./engine/fake-worker";
import type { DocSelection, DocWorkerEnvelope, DocWorkerReply } from "./engine/protocol";
import { DocEngine } from "./engine/shared";
import { TypedLog } from "./engine/typed";
import { createDocFontRegistry, type FontFaceLike } from "./fonts/faces";

const DOC = "Lettera.docx";
const WATCHER = { actor: { kind: "watcher" } } as Origin;
const dec = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const at = (off: number): DocSelection => ({ anchor: { story: "body", path: [0], off }, focus: { story: "body", path: [0], off } });

async function rig(text = "ciao", prepare: (state: ReturnType<typeof createFakeDocumentPackageState>) => void = () => {}, system: () => Promise<Uint8Array[]> = async () => []) {
  const state = createFakeDocumentPackageState();
  state.files.set(DOC, { format: "docx", bytes: new TextEncoder().encode(text), revision: 1, readonly: null, missing: [], lang: null, body_only: false });
  prepare(state);
  const fake = fakeDocumentPackageApi(state);
  const port = {
    readPackage: vi.fn(fake.readPackage),
    writePackage: vi.fn(fake.writePackage),
    saveDraft: vi.fn(fake.saveDraft),
    readDraftPackage: vi.fn(fake.readDraftPackage),
    discardDraft: vi.fn(async (id: string) => void state.drafts.delete(id)),
    documentClosed: vi.fn(async () => {}),
  };
  const workers: FakeDocWorker[] = [];
  /** I comandi arrivati a ogni worker; `before` vede ciò che parte, e può non farlo arrivare. */
  const sent: string[][] = [];
  /** `after` riscrive ciò che un worker risponde. */
  const hook: { before: ((envelope: DocWorkerEnvelope, worker: number) => boolean) | null; after: ((reply: DocWorkerReply) => DocWorkerReply) | null } = { before: null, after: null };
  const createFace = (name: string): FontFaceLike => {
    const face: FontFaceLike = { family: name, load: async () => face };
    return face;
  };
  const sessions = new PackageSessions<DocEngine>({
    port,
    vault: () => null,
    openKey: () => "chiave",
    engine: ({ crashed }) => new DocEngine({
      port: () => {
        const real = createFakeDocWorker();
        const mine = workers.push(real) - 1;
        const list: string[] = [];
        sent.push(list);
        return {
          ...real,
          post(envelope, transfer) {
            if (envelope.request.type === "cmd") list.push(envelope.request.command);
            if (hook.before?.(envelope, mine) === false) return;
            real.post(envelope, transfer);
          },
          onMessage: (handler) => real.onMessage((reply) => handler(hook.after?.(reply) ?? reply)),
        };
      },
      crashed,
      fonts: { twins: async () => [], registry: createDocFontRegistry({ createFace, fontSet: null, digest: async (b) => [...b].join(".") }) },
      system,
    }),
  });
  const lease = sessions.acquire(DOC);
  await lease.ready;
  let where: DocSelection = at(0);
  const cmd = async (command: string, params?: unknown, selection: DocSelection = where): Promise<void> => {
    const landed = lease.command();
    try {
      const { outcome, changed } = await lease.engine.cmd(selection, command, params, { pane: "a" });
      where = outcome.selection;
      if (changed) lease.edited("a");
    } finally {
      landed();
    }
  };
  let reopened = 0;
  lease.subscribe((event) => { if (event.kind === "reopened") reopened += 1; });
  return {
    state, port, sessions, lease, workers, sent, hook, cmd,
    /** Il worker cade, e basta: chi prova dice che cosa aspetta. */
    fall: (): void => workers[workers.length - 1]!.simulateCrash(),
    /** Un'altra app riscrive il file. */
    outside: (text: string): void => rewritePackage(state, DOC, text),
    draft: (): string | null => (state.drafts.has(DOC) ? dec(state.drafts.get(DOC)!.bytes) : null),
    type: async (letters: string): Promise<void> => {
      for (const text of letters) await cmd("text.insert", { text });
    },
    crash: async (): Promise<void> => {
      const before = reopened;
      workers[workers.length - 1]!.simulateCrash();
      await vi.waitFor(() => expect(reopened).toBe(before + 1));
    },
    text: async (): Promise<string> => dec((await lease.engine.client.serialize(lease.engine.docId!)).bytes),
    file: (): string => dec(state.files.get(DOC)!.bytes),
  };
}

beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe("il motore cade dopo l'ultima copia", () => {
  it("la battitura torna nell'ordine, una volta sola, e si salva", async () => {
    const r = await rig();
    await r.type("abc");
    await r.cmd("text.backspace");
    await r.cmd("text.newParagraph");
    await r.type("d");
    await r.crash();
    expect(await r.text()).toBe("ab\ndciao");
    expect(r.lease.notice()).toBe("crashed");
    expect(r.lease.engine.edited).toBe(true);
    expect(r.sessions.isDirty(DOC)).toBe(true);
    expect(await r.sessions.flush(DOC)).toBe(false);
    expect(r.file()).toBe("ab\ndciao");
  });

  it("dopo un salvataggio si ridà solo ciò che il file non ha, e si continua da lì", async () => {
    const r = await rig();
    await r.type("ab");
    await r.sessions.flush(DOC);
    await r.type("cd");
    await r.crash();
    expect(await r.text()).toBe("abcdciao");
    expect(r.sent[1]).toEqual(["text.insert", "text.insert"]);
    await r.type("e");
    expect(await r.text()).toBe("abcdeciao");
  });

  it("una bozza che l'host non ha preso non fa perdere né raddoppiare niente", async () => {
    const r = await rig();
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    r.port.saveDraft.mockRejectedValue(new Error("disco pieno"));
    await r.type("ab");
    expect(await r.sessions.flushBeforeClose()).toEqual([DOC]);
    await r.type("c");
    await r.crash();
    expect(await r.text()).toBe("abcciao");
    expect(r.sessions.isDirty(DOC)).toBe(true);
  });

  it("il comando rimasto senza risposta non si ridà: può averlo fatto cadere lui", async () => {
    const r = await rig();
    await r.type("ab");
    r.hook.before = ({ request }) => !(request.type === "cmd" && (request.params as { text?: string }).text === "!");
    const lost = r.cmd("text.insert", { text: "!" }).then(() => "eseguito", () => "perso");
    await vi.waitFor(() => expect(r.sent[0]).toHaveLength(3));
    await r.crash();
    expect(await lost).toBe("perso");
    expect(await r.text()).toBe("abciao");
  });

  it("se il motore cade di nuovo mentre la si ridà, si riapre la copia e basta", async () => {
    const r = await rig();
    await r.type("ab");
    r.hook.before = ({ request }, worker) => {
      if (worker === 0 || request.type !== "cmd") return true;
      queueMicrotask(() => r.workers[worker]!.simulateCrash());
      return false;
    };
    await r.crash();
    expect(r.workers).toHaveLength(3);
    expect(r.sent.slice(1)).toEqual([["text.insert"], []]);
    expect(await r.text()).toBe("ciao");
  });

  it("caduto ancora prima di una copia nuova, la stessa battitura non si ridà all'infinito", async () => {
    const r = await rig();
    await r.type("ab");
    await r.crash();
    expect(await r.text()).toBe("abciao");
    await r.crash();
    expect(await r.text()).toBe("ciao");
  });

  it("un cursore che non torna dov'era ferma tutto: niente testo in un altro posto", async () => {
    const r = await rig();
    await r.type("ab");
    const { simulateCrash } = r.workers[0]!;
    // Il file si riapre più corto di com'era: le posizioni non sono più quelle.
    await r.cmd("caret.end");
    await r.type("z");
    r.port.readPackage.mockResolvedValue({ ...(await r.port.readPackage(DOC, "chiave")), bytes: new TextEncoder().encode("c") });
    simulateCrash();
    await vi.waitFor(() => expect(r.lease.notice()).toBe("crashed"));
    expect(await r.text()).toBe("c");
  });

  it("un comando di un altro tipo ferma l'elenco: torna ciò che viene prima, non ciò che ne dipende", async () => {
    const r = await rig();
    await r.type("ab");
    await r.cmd("format.bold");
    await r.type("c");
    await r.crash();
    expect(await r.text()).toBe("abciao");
  });

  it("un tasto dato mentre il documento si riapre non passa davanti a ciò che si sta ridando", async () => {
    const r = await rig();
    await r.type("ab");
    let early: Promise<string> | null = null;
    r.hook.before = ({ request }, worker) => {
      if (worker === 1 && request.type === "cmd") early ??= r.cmd("text.insert", { text: "X" }).then(() => "eseguito", () => "rifiutato");
      return true;
    };
    await r.crash();
    expect(await early!).toBe("rifiutato");
    expect(await r.text()).toBe("abciao");
  });

  it("cambiato il file da fuori, si apre quello nuovo e non gli si ridà niente", async () => {
    const r = await rig();
    await r.type("ab");
    r.port.readPackage.mockResolvedValue({ ...(await r.port.readPackage(DOC, "chiave")), bytes: new TextEncoder().encode("altro"), revision: "9" });
    await r.crash();
    expect(await r.text()).toBe("altro");
    expect(r.sent[1]).toEqual([]);
  });
});

/** Una promessa che si compie a comando. */
function gate(): { readonly passed: Promise<void>; readonly open: () => void } {
  let open!: () => void;
  const passed = new Promise<void>((done) => (open = done));
  return { passed, open };
}

/** La prossima lettura del file aspetta `held`, poi legge davvero (o fallisce). */
function holdRead(r: Awaited<ReturnType<typeof rig>>, held: Promise<void>, fails = false): void {
  const real = r.port.readPackage.getMockImplementation()!;
  r.port.readPackage.mockImplementationOnce(async (...args) => {
    await held;
    if (fails) throw new Error("il file non si legge");
    return real(...args);
  });
}

describe("il file cambia da fuori mentre si scrive, o insieme al guasto", () => {
  it("le lettere battute durante la rilettura restano: niente si sostituisce, e si passa dal conflitto", async () => {
    const r = await rig();
    const held = gate();
    holdRead(r, held.passed);
    r.outside("altro");
    const change = r.sessions.handleExternalChange(DOC, WATCHER)!;
    await r.type("ab");
    held.open();
    expect(await change).toEqual({ kind: "warning", cause: "altra_app" });
    expect(await r.text()).toBe("abciao");
    expect(r.sessions.isDirty(DOC)).toBe(true);
    await r.sessions.flush(DOC);
    expect(r.lease.saveState()).toBe("conflitto");
    expect(r.file()).toBe("altro");
  });

  it("anche una lettera ancora senza risposta quando il file è letto", async () => {
    const r = await rig();
    const held = gate();
    holdRead(r, held.passed);
    r.outside("altro");
    const change = r.sessions.handleExternalChange(DOC, WATCHER)!;
    const typed = r.type("a");
    held.open();
    await typed;
    expect(await change).toMatchObject({ kind: "warning" });
    expect(await r.text()).toBe("aciao");
  });

  it("un conflitto resta conflitto dopo il guasto, con ciò che si stava scrivendo, e la bozza non se ne va", async () => {
    const r = await rig();
    await r.type("ab");
    r.outside("altro");
    await r.sessions.flush(DOC);
    expect(r.lease.saveState()).toBe("conflitto");
    await vi.waitFor(() => expect(r.draft()).toBe("abciao"));
    // Ancora una lettera, che nessuna copia ha.
    await r.type("c");
    await r.crash();
    expect(await r.text()).toBe("abcciao");
    expect(r.lease.saveState()).toBe("conflitto");
    await r.type("d");
    await r.sessions.flush(DOC);
    expect(r.file()).toBe("altro");
    expect(r.draft()).not.toBeNull();
    // La scelta è ancora della persona, e fa ciò che dice.
    await r.sessions.resolveConflict(DOC, "mine");
    expect(r.file()).toBe("abcdciao");
  });

  it("dopo il guasto in conflitto «Usa disco» dà il file", async () => {
    const r = await rig();
    await r.type("ab");
    r.outside("altro");
    await r.sessions.flush(DOC);
    await r.crash();
    expect(r.lease.saveState()).toBe("conflitto");
    await r.sessions.resolveConflict(DOC, "theirs");
    expect(await r.text()).toBe("altro");
    expect(r.lease.saveState()).toBe("salvato");
  });

  it("«Usa disco» col file che non si legge: il testo è ancora lì, e resta in conflitto, non «salvato»", async () => {
    const r = await rig();
    await r.type("ab");
    r.outside("altro");
    await r.sessions.flush(DOC);
    holdRead(r, Promise.resolve(), true);
    expect(await r.sessions.resolveConflict(DOC, "theirs")).toMatchObject({ kind: "discarded", reload: { kind: "unavailable" } });
    expect(await r.text()).toBe("abciao");
    expect(r.sessions.isDirty(DOC)).toBe(true);
    expect(r.lease.saveState()).toBe("conflitto");
  });

  it("ciò che si scrive mentre «Usa disco» legge non si butta", async () => {
    const r = await rig();
    await r.type("ab");
    r.outside("altro");
    await r.sessions.flush(DOC);
    const held = gate();
    holdRead(r, held.passed);
    const choice = r.sessions.resolveConflict(DOC, "theirs");
    await r.type("c");
    held.open();
    expect(await choice).toMatchObject({ reload: { kind: "stale" } });
    expect(await r.text()).toContain("c");
    expect(r.lease.saveState()).toBe("conflitto");
    expect(r.file()).toBe("altro");
  });

  it("il file cambiato di cui nessuno aveva detto niente: il guasto non butta la battitura, e il salvataggio trova il conflitto", async () => {
    const r = await rig();
    await r.type("ab");
    await r.sessions.flush(DOC);
    await r.type("c");
    r.outside("altro");
    await r.crash();
    expect(await r.text()).toBe("abcciao");
    await r.sessions.flush(DOC);
    expect(r.lease.saveState()).toBe("conflitto");
    expect(r.file()).toBe("altro");
  });

  it("con una bozza di un'altra revisione messa da parte la battitura torna lo stesso", async () => {
    const r = await rig("ciao", (state) => void state.drafts.set(DOC, { base: "vecchia", bytes: new TextEncoder().encode("d'altri") } as never));
    expect(r.lease.notice()).toBe("draft-kept");
    await r.type("ab");
    await r.crash();
    expect(await r.text()).toBe("abciao");
    expect(r.sessions.isDirty(DOC)).toBe(true);
  });

  it("un avviso di cambio la cui lettura fallisce non lascia il documento in attesa per sempre", async () => {
    const r = await rig();
    const held = gate();
    holdRead(r, held.passed);
    holdRead(r, Promise.resolve(), true);
    r.fall();
    await vi.waitFor(() => expect(r.port.readPackage).toHaveBeenCalledTimes(2));
    const change = r.sessions.handleExternalChange(DOC, WATCHER)!;
    await new Promise((done) => setTimeout(done, 20));
    held.open();
    await change;
    await r.type("a");
    expect(await r.sessions.flush(DOC)).toBe(false);
    expect(r.file()).toBe("aciao");
    expect(r.sessions.writesInFlight()).toBe(false);
  }, 3_000);
});

describe("il motore che cade mentre si riapre, o che non si riapre", () => {
  /** Un riquadro in Scrittura: riaprendo, il motore passa alla vista Web. */
  const writing = async (r: Awaited<ReturnType<typeof rig>>): Promise<void> => {
    r.lease.engine.viewer().writing(400);
    await r.lease.engine.dressed();
    expect(r.sent[0]).toContain("view.webLayout");
  };
  /** Dal secondo worker fino a `last`, la vista Web lo fa cadere. */
  const fallsOnView = (r: Awaited<ReturnType<typeof rig>>, last: number): void => {
    r.hook.before = ({ request }, worker) => {
      if (worker === 0 || worker > last || request.type !== "cmd" || request.command !== "view.webLayout") return true;
      queueMicrotask(() => r.workers[worker]!.simulateCrash());
      return false;
    };
  };

  it("caduto sulla vista, dopo la battitura ridata: si riapre la copia, senza ridare niente, e si scrive", async () => {
    const r = await rig();
    await writing(r);
    await r.type("ab");
    fallsOnView(r, 1);
    await r.crash();
    expect(await r.text()).toBe("ciao");
    await r.cmd("text.insert", { text: "z" }, at(0));
    expect(await r.sessions.flush(DOC)).toBe(false);
    expect(r.file()).toBe("zciao");
  });

  it("caduto anche così: è un documento che non si apre, si può riprovare, e la chiusura non resta bloccata", async () => {
    const r = await rig();
    await writing(r);
    await r.type("ab");
    fallsOnView(r, Infinity);
    r.fall();
    await vi.waitFor(() => expect(r.lease.error()).not.toBeNull());
    await new Promise((done) => setTimeout(done, 30));
    expect(r.workers.length).toBeLessThanOrEqual(4);
    // «ab» non c'è più in nessuna copia: si dice una volta.
    expect(await r.sessions.recordHeld()).toHaveLength(1);
    expect(await r.sessions.recordHeld()).toEqual([]);
    expect(await r.sessions.flushBeforeClose()).toEqual([]);
    r.hook.before = null;
    await r.lease.retry();
    expect(await r.text()).toBe("ciao");
    await r.cmd("text.insert", { text: "z" }, at(0));
    expect(await r.text()).toBe("zciao");
  });

  it("caduto a ogni riapertura appena riuscita: ci si ferma e lo si dice", async () => {
    const r = await rig();
    r.lease.subscribe((event) => { if (event.kind === "reopened") queueMicrotask(r.fall); });
    r.fall();
    await vi.waitFor(() => expect(r.lease.error()).not.toBeNull());
    const { length } = r.workers;
    await new Promise((done) => setTimeout(done, 30));
    expect(r.workers).toHaveLength(length);
    expect(length).toBeLessThanOrEqual(5);
  });

  it("finché la vista non è pronta il documento non è di nessuno: un comando di un riquadro rifiuta, come quelli in fila", async () => {
    const r = await rig();
    await writing(r);
    await r.type("ab");
    let dressing = false;
    let free = (): void => {};
    r.hook.before = (envelope, worker) => {
      if (worker === 0 || dressing || envelope.request.type !== "cmd" || envelope.request.command !== "view.webLayout") return true;
      dressing = true;
      free = () => r.workers[worker]!.post(envelope);
      return false;
    };
    r.fall();
    await vi.waitFor(() => expect(dressing).toBe(true));
    expect(r.lease.engine.docId).toBeNull();
    await expect(r.cmd("text.insert", { text: "z" }, at(3))).rejects.toThrow("non è aperto");
    free();
    await vi.waitFor(() => expect(r.lease.engine.docId).not.toBeNull());
    expect(await r.text()).toBe("abciao");
  });

  /** Al documento manca un carattere, e il sistema ce l'ha. */
  const missing = (reply: DocWorkerReply): DocWorkerReply =>
    reply.ok && reply.result.type === "fontsNeeded" ? { ...reply, result: { ...reply.result, fonts: [{ font: "Suo", shownAs: ["Altro"], metricCompatible: false }] } } : reply;
  /** Dal secondo worker fino a `last`, il primo carattere trovato lo fa cadere. */
  const fallsOnFont = (r: Awaited<ReturnType<typeof rig>>, last: number): void => {
    r.hook.before = ({ request }, worker) => {
      if (worker === 0 || worker > last || request.type !== "addFont") return true;
      queueMicrotask(() => r.workers[worker]!.simulateCrash());
      return false;
    };
  };

  it("caduto mentre si cercano i caratteri: non è riaperto, e si può riprovare", async () => {
    const r = await rig("ciao", undefined, async () => [new Uint8Array([1])]);
    r.hook.after = missing;
    fallsOnFont(r, 1);
    r.fall();
    await vi.waitFor(() => expect(r.workers).toHaveLength(2));
    await vi.waitFor(() => expect(r.lease.error()).not.toBeNull());
    await r.lease.retry();
    expect(await r.text()).toBe("ciao");
  });

  it("un carattere che il motore non legge non ferma l'apertura", async () => {
    const r = await rig("ciao", undefined, async () => [new Uint8Array([1])]);
    let refused = 0;
    r.hook.after = (reply) => {
      if (!reply.ok || reply.result.type !== "addFont") return missing(reply);
      refused += 1;
      return { kind: "reply", id: reply.id, ok: false, error: { code: "invalid_reply", message: "non si legge" } };
    };
    await r.crash();
    expect(refused).toBe(1);
    expect(r.lease.error()).toBeNull();
    expect(await r.text()).toBe("ciao");
  });

  it("caduto alla prima apertura e riaperto: chi arriva dopo trova il documento pronto", async () => {
    const r = await rig();
    let first = true;
    r.hook.before = ({ request }) => {
      if (!first || request.type !== "open") return true;
      first = false;
      queueMicrotask(r.fall);
      return false;
    };
    r.state.files.set("Due.docx", r.state.files.get(DOC)!);
    const lease = r.sessions.acquire("Due.docx");
    await expect(lease.ready).rejects.toThrow();
    await vi.waitFor(() => expect(lease.engine.docId).not.toBeNull());
    await expect(r.sessions.acquire("Due.docx").ready).resolves.toBeUndefined();
  });

  it("non riaperto, con della battitura che solo il motore aveva: chi chiude lo sa una volta, poi esce", async () => {
    for (const ask of ["recordHeld", "flushBeforeClose"] as const) {
      const r = await rig();
      await r.type("ab");
      holdRead(r, Promise.resolve(), true);
      r.fall();
      await vi.waitFor(() => expect(r.lease.error()).not.toBeNull());
      expect(r.sessions.protectNow()).toEqual([DOC]);
      expect(await r.sessions[ask]()).toHaveLength(1);
      expect(await r.sessions.recordHeld()).toEqual([]);
      expect(await r.sessions.flushBeforeClose()).toEqual([]);
      // Restando, la ricarica chiede ancora, e «Riprova» la ridà.
      expect(r.sessions.protectNow()).toEqual([DOC]);
      await r.lease.retry();
      expect(await r.text()).toBe("abciao");
      await r.sessions.flush(DOC);
      expect(r.sessions.protectNow()).toEqual([]);
    }
  });

  it("«Riprova» dopo un guasto ridà ciò che solo la memoria aveva, e la battitura dopo", async () => {
    const r = await rig();
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    r.port.saveDraft.mockRejectedValue(new Error("disco pieno"));
    await r.type("ab");
    await r.sessions.flush(DOC);
    await r.type("c");
    holdRead(r, Promise.resolve(), true);
    r.fall();
    await vi.waitFor(() => expect(r.lease.error()).not.toBeNull());
    await r.lease.retry();
    expect(await r.text()).toBe("abcciao");
    expect(r.sessions.isDirty(DOC)).toBe(true);
  });

  it("non riaperto, ciò che solo la memoria ha va in bozza prima di chiudere; se non ci va, chi chiude lo sa", async () => {
    const r = await rig();
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    const save = r.port.saveDraft.getMockImplementation()!;
    r.port.saveDraft.mockRejectedValue(new Error("disco pieno"));
    await r.type("ab");
    await r.sessions.flush(DOC);
    r.port.readPackage.mockRejectedValue(new Error("il file non si legge"));
    r.fall();
    await vi.waitFor(() => expect(r.lease.error()).not.toBeNull());
    expect(await r.sessions.flushBeforeClose()).toEqual([DOC]);
    expect(r.sessions.protectNow()).toEqual([DOC]);
    r.port.saveDraft.mockImplementation(save);
    expect(await r.sessions.flushBeforeClose()).toEqual([]);
    expect(r.draft()).toBe("abciao");
    expect(r.sessions.protectNow()).toEqual([]);
  });
});

describe("ciò che si segna per ridarlo", () => {
  const insert = (log: TypedLog, off: number, text: string): void =>
    log.ran(at(off), "text.insert", { text }, { pane: "a" }, at(off + text.length), true);

  it("un formato scelto appena aperto, senza selezione, ferma la battitura che lo usa", () => {
    const log = new TypedLog();
    log.opened(false);
    log.ran(null, "format.bold", undefined, { pane: "a" }, at(0), false);
    insert(log, 0, "x");
    expect(log.since()).toMatchObject({ commands: [], whole: false });
  });

  it("i comandi che il motore si manda da sé non la fermano", () => {
    const log = new TypedLog();
    log.opened(false);
    log.ran(null, "review.markup", { value: "allMarkup" }, undefined, at(0), false);
    insert(log, 0, "x");
    expect(log.since().commands).toHaveLength(1);
  });
});
