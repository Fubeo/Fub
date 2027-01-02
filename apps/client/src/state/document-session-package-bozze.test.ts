// Una bozza che non discende dal file di adesso, la scelta di un conflitto che
// non arriva sul disco, e la sessione che si chiude mentre ha ancora da fare.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOC, dec, deferred, enc, rig, type Rig } from "./document-session-package-test-support";

const fileText = (r: Rig): string => dec(r.state.files.get(DOC)!.bytes);
const draftText = (r: Rig): string | null => {
  const draft = r.state.drafts.get(DOC);
  return draft ? dec(draft.bytes) : null;
};
const outside = (r: Rig, text: string, revision: number): void => {
  r.state.files.set(DOC, { ...r.state.files.get(DOC)!, revision, bytes: enc(text) });
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("una bozza di un'altra revisione", () => {
  it("si riapre in conflitto col disco, e non si perde continuando a scrivere", async () => {
    const r = rig("disco", 3);
    r.state.drafts.set(DOC, { base: "1", at: "0", bytes: enc("mio") });
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    expect(lease.engine.text).toBe("mio");
    expect(lease.notice()).toBe("recovered");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lease.saveState()).toBe("conflitto");
    expect(r.events).toContainEqual(expect.objectContaining({ kind: "save-failed", outcome: "conflitto" }));
    lease.engine.text = "mio e altro";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fileText(r)).toBe("disco");
    expect(draftText(r)).toBe("mio e altro");
  });

  it("guardata e richiusa resta in bozza, e «Usa disco» la toglie", async () => {
    const r = rig("disco", 3);
    r.state.drafts.set(DOC, { base: "1", at: "0", bytes: enc("mio") });
    const first = r.sessions.acquire(DOC);
    await first.ready;
    first.release();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(r.sessions.has(DOC)).toBe(false);
    expect(fileText(r)).toBe("disco");
    expect(draftText(r)).toBe("mio");
    const again = r.sessions.acquire(DOC);
    await again.ready;
    await vi.advanceTimersByTimeAsync(5_000);
    await r.sessions.resolveConflict(DOC, "theirs");
    await vi.advanceTimersByTimeAsync(0);
    expect(again.engine.text).toBe("disco");
    expect(draftText(r)).toBeNull();
  });

  it("uguale al file non è un conflitto: era già salvata", async () => {
    const r = rig("mio", 3);
    r.state.drafts.set(DOC, { base: "1", at: "0", bytes: enc("mio") });
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lease.notice()).toBeNull();
    expect(lease.saveState()).toBe("salvato");
    expect(r.port.writePackage).not.toHaveBeenCalled();
    expect(draftText(r)).toBeNull();
  });
});

describe("«Tieni la mia» che non arriva sul disco", () => {
  const inConflict = async (r: Rig) => {
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    outside(r, "loro", 5);
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lease.saveState()).toBe("conflitto");
    expect(r.state.drafts.get(DOC)!.base).toBe("1");
    return lease;
  };

  it("rifà la bozza sulla revisione scelta", async () => {
    const r = rig();
    await inConflict(r);
    r.port.writePackage.mockRejectedValueOnce(new Error("disco pieno"));
    await r.sessions.resolveConflict(DOC, "mine");
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state.drafts.get(DOC)!.base).toBe("5");
    expect(draftText(r)).toBe("mio");
  });

  it("col motore che cade mentre salva, riapre il lavoro dalla bozza di prima", async () => {
    const r = rig();
    const lease = await inConflict(r);
    let fall!: (error: Error) => void;
    lease.engine.gate = new Promise((_, reject) => (fall = reject));
    void r.sessions.resolveConflict(DOC, "mine");
    await vi.advanceTimersByTimeAsync(0);
    lease.engine.gate = null;
    lease.engine.text = "";
    lease.engine.crashed();
    fall(new Error("caduto"));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(lease.engine.text).toBe("mio");
    expect(fileText(r)).toBe("mio");
  });
});

describe("due «Tieni la mia» di fila", () => {
  it("col motore che cade, riapre il lavoro dalla bozza di prima della prima", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    outside(r, "loro", 5);
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(5_000);
    outside(r, "loro ancora", 7);
    r.port.saveDraft.mockRejectedValue(new Error("disco pieno"));
    await r.sessions.resolveConflict(DOC, "mine");
    await vi.advanceTimersByTimeAsync(0);
    expect(lease.saveState()).toBe("conflitto");
    expect(r.state.drafts.get(DOC)!.base).toBe("1");
    let fall!: (error: Error) => void;
    lease.engine.gate = new Promise((_, reject) => (fall = reject));
    void r.sessions.resolveConflict(DOC, "mine");
    await vi.advanceTimersByTimeAsync(0);
    lease.engine.gate = null;
    lease.engine.text = "";
    lease.engine.crashed();
    fall(new Error("caduto"));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(lease.engine.text).toBe("mio");
    expect(fileText(r)).toBe("mio");
  });

  it("rinominato durante il conflitto, la bozza del nome di prima vale ancora", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    outside(r, "loro", 5);
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(5_000);
    r.port.saveDraft.mockRejectedValue(new Error("disco pieno"));
    r.state.files.set("nuovo.docx", r.state.files.get(DOC)!);
    r.state.files.delete(DOC);
    r.sessions.rename(DOC, "nuovo.docx");
    let fall!: (error: Error) => void;
    lease.engine.gate = new Promise((_, reject) => (fall = reject));
    void r.sessions.resolveConflict("nuovo.docx", "mine");
    await vi.advanceTimersByTimeAsync(0);
    lease.engine.gate = null;
    lease.engine.text = "";
    lease.engine.crashed();
    fall(new Error("caduto"));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(lease.engine.text).toBe("mio");
    expect(dec(r.state.files.get("nuovo.docx")!.bytes)).toBe("mio");
  });
});

describe("la sessione che si chiude", () => {
  it("riaperta, scritta e lasciata mentre la bozza si scrive: mette al sicuro anche le ultime parole", async () => {
    const r = rig();
    const a = r.sessions.acquire(DOC);
    await a.ready;
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    const drafts = [deferred(), deferred()];
    const save = r.port.saveDraft.getMockImplementation()!;
    for (const draft of drafts) {
      r.port.saveDraft.mockImplementationOnce(async (...args) => {
        await draft.promise;
        return save(...args);
      });
    }
    a.engine.text = "uno";
    a.edited("a");
    a.release();
    await vi.advanceTimersByTimeAsync(10);
    const b = r.sessions.acquire(DOC);
    expect(b.engine).toBe(a.engine);
    b.engine.text = "uno due";
    b.edited("b");
    drafts[0]!.resolve();
    await vi.advanceTimersByTimeAsync(10);
    expect(r.port.saveDraft).toHaveBeenCalledTimes(2);
    b.engine.text = "uno due tre";
    b.edited("b");
    b.release();
    drafts[1]!.resolve();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(r.sessions.has(DOC)).toBe(false);
    expect(draftText(r)).toBe("uno due tre");
  });

  it("un salvataggio in fila non scrive dopo la chiusura", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const first = deferred();
    const write = r.port.writePackage.getMockImplementation()!;
    r.port.writePackage.mockImplementationOnce(async (...args) => {
      await first.promise;
      return write(...args);
    });
    lease.engine.text = "uno";
    lease.edited("a");
    void r.sessions.flush(DOC);
    await vi.advanceTimersByTimeAsync(0);
    lease.engine.text = "uno due";
    lease.edited("a");
    void r.sessions.flush(DOC);
    r.sessions.closeAll();
    first.resolve();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(r.port.writePackage).toHaveBeenCalledTimes(1);
  });

  it("un esito arrivato dopo la chiusura non toglie la bozza di chi ha riaperto", async () => {
    const r = rig();
    const old = r.sessions.acquire(DOC);
    await old.ready;
    const first = deferred();
    const write = r.port.writePackage.getMockImplementation()!;
    r.port.writePackage.mockImplementationOnce(async (...args) => {
      await first.promise;
      return write(...args);
    });
    old.engine.text = "uno";
    old.edited("a");
    void r.sessions.flush(DOC);
    await vi.advanceTimersByTimeAsync(0);
    r.sessions.closeAll();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    lease.engine.text = "nuovo";
    lease.edited("b");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(draftText(r)).toBe("nuovo");
    first.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(draftText(r)).toBe("nuovo");
  });
});

describe("un documento rinato mentre la sessione di quello sparito si chiude", () => {
  /// La sessione vecchia ha «vecchio» non salvato, il file sparisce e il riquadro se ne va col motore che tace.
  const reborn = async (r: Rig) => {
    const old = r.sessions.acquire(DOC);
    await old.ready;
    old.engine.text = "vecchio";
    old.edited("a");
    const gate = deferred();
    old.engine.gate = gate.promise;
    void r.sessions.removed(DOC);
    old.release();
    await vi.advanceTimersByTimeAsync(0);
    r.state.drafts.delete(DOC);
    outside(r, "rinato", 7);
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    return { lease, answer: gate.resolve };
  };

  it("ha la sua sessione, e ciò che ci si scrive va nel file", async () => {
    const r = rig();
    const { lease, answer } = await reborn(r);
    expect(lease.gone()).toBe(false);
    lease.engine.text = "rinato e altro";
    lease.edited("b");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fileText(r)).toBe("rinato e altro");
    answer();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fileText(r)).toBe("rinato e altro");
    expect(r.sessions.has(DOC)).toBe(true);
  });

  it("la bozza tardiva di quello sparito non copre la sua", async () => {
    const r = rig();
    const { lease, answer } = await reborn(r);
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    lease.engine.text = "nuovo";
    lease.edited("b");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(draftText(r)).toBe("nuovo");
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(draftText(r)).toBe("nuovo");
  });
});

describe("una scrittura lenta che finisce dopo la chiusura", () => {
  /// La sessione vecchia scrive «uno» e si chiude; il documento riaperto ha
  /// «nuovo» soltanto in bozza. `land` fa finire la scrittura di prima.
  const reopened = async (r: Rig, outcome: "scrive" | "fallisce") => {
    const old = r.sessions.acquire(DOC);
    await old.ready;
    const slow = deferred();
    const write = r.port.writePackage.getMockImplementation()!;
    r.port.writePackage.mockImplementationOnce(async (...args) => {
      await slow.promise;
      if (outcome === "fallisce") throw new Error("disco staccato");
      return write(...args);
    });
    old.engine.text = "uno";
    old.edited("a");
    void r.sessions.flush(DOC);
    await vi.advanceTimersByTimeAsync(0);
    r.sessions.closeAll();
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    lease.engine.text = "nuovo";
    lease.edited("b");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(draftText(r)).toBe("nuovo");
    const land = async () => {
      slow.resolve();
      await vi.advanceTimersByTimeAsync(0);
    };
    return { lease, land };
  };

  it("fallita, non scrive la sua bozza su quella di chi ha riaperto", async () => {
    const r = rig();
    const { land } = await reopened(r, "fallisce");
    r.events.length = 0;
    await land();
    expect(draftText(r)).toBe("nuovo");
    expect(r.events).toEqual([]);
  });

  it("riuscita, non toglie la bozza lasciata da chi ha riaperto e richiuso", async () => {
    const r = rig();
    const { lease, land } = await reopened(r, "scrive");
    lease.release();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(r.sessions.has(DOC)).toBe(false);
    await land();
    expect(fileText(r)).toBe("uno");
    expect(draftText(r)).toBe("nuovo");
  });

  it("fallita senza che nessuno abbia riaperto, mette il lavoro in bozza", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const slow = deferred();
    r.port.writePackage.mockImplementationOnce(async () => {
      await slow.promise;
      throw new Error("disco staccato");
    });
    lease.engine.text = "uno";
    lease.edited("a");
    void r.sessions.flush(DOC);
    await vi.advanceTimersByTimeAsync(0);
    r.sessions.closeAll();
    slow.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(draftText(r)).toBe("uno");
  });
});

it("riaperta, scritta e lasciata mentre il file si scrive: le ultime parole vanno nel file", async () => {
  const r = rig();
  const a = r.sessions.acquire(DOC);
  await a.ready;
  const slow = deferred();
  const write = r.port.writePackage.getMockImplementation()!;
  r.port.writePackage.mockImplementationOnce(async (...args) => {
    await slow.promise;
    return write(...args);
  });
  a.engine.text = "uno";
  a.edited("a");
  a.release();
  await vi.advanceTimersByTimeAsync(10);
  const b = r.sessions.acquire(DOC);
  b.engine.text = "uno due";
  b.edited("b");
  b.release();
  slow.resolve();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(r.sessions.has(DOC)).toBe(false);
  expect(fileText(r)).toBe("uno due");
  expect(draftText(r)).toBeNull();
});

it("una copia appena creata lascia libera la sua chiave, riuscita o no", async () => {
  const r = rig();
  await r.sessions.createCopy("copia.docx", enc("testo"));
  expect(r.port.documentClosed).toHaveBeenCalledTimes(1);
  expect(r.port.documentClosed).toHaveBeenCalledWith("chiave-1", null);
  await expect(r.sessions.createCopy(DOC, enc("altro"))).rejects.toThrow();
  expect(r.port.documentClosed).toHaveBeenCalledTimes(2);
});
