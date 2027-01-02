import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOC, dec, deferred, enc, rig, type Rig } from "./document-session-package-test-support";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("la bozza segue il documento rinominato", () => {
  function moveFile(r: Rig, from: string, to: string): void {
    const record = r.state.files.get(from)!;
    r.state.files.delete(from);
    r.state.files.set(to, record);
  }

  function holdDiscard(r: Rig) {
    const gate = deferred();
    const discard = r.port.discardDraft.getMockImplementation()!;
    r.port.discardDraft.mockImplementationOnce(async (...args) => { await gate.promise; return discard(...args); });
    return gate;
  }

  async function inConflict() {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.state.files.get(DOC)!.revision = 5;
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(lease.saveState()).toBe("conflitto");
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");
    return { r, lease };
  }

  it("in conflitto e rinominato, la bozza passa al nome nuovo e quella vecchia sparisce", async () => {
    const { r, lease } = await inConflict();
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dec(r.state.drafts.get("nuovo.docx")!.bytes)).toBe("mio");
    expect(r.state.drafts.has(DOC)).toBe(false);
    expect(lease.saveState()).toBe("conflitto");
  });

  it("subito dopo la rinomina il documento non è protetto finché non ha la bozza nuova", async () => {
    const { r } = await inConflict();
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    expect(r.sessions.protectNow()).toEqual(["nuovo.docx"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(dec(r.state.drafts.get("nuovo.docx")!.bytes)).toBe("mio");
    expect(r.state.drafts.has(DOC)).toBe(false);
    expect(r.sessions.protectNow()).toEqual([]);
  });

  it("rinominato mentre la bozza è in volo, si rifà sul nome nuovo e toglie quella vecchia", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.port.writePackage.mockImplementation(() => new Promise(() => {}));
    const gate = deferred();
    const save = r.port.saveDraft.getMockImplementation()!;
    r.port.saveDraft.mockImplementationOnce(async (...args) => {
      await gate.promise;
      return save(...args);
    });
    lease.engine.text = "in volo";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(r.port.saveDraft).toHaveBeenCalledTimes(1);
    expect(r.port.saveDraft.mock.calls[0]![0]).toBe(DOC);

    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(dec(r.state.drafts.get("nuovo.docx")!.bytes)).toBe("in volo");
    expect(r.state.drafts.has(DOC)).toBe(false);
  });

  it("se la bozza sul nome nuovo fallisce, quella sul nome di prima resta", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { r } = await inConflict();
    r.port.saveDraft.mockRejectedValueOnce(new Error("disco pieno"));
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(r.port.saveDraft).toHaveBeenLastCalledWith("nuovo.docx", "1", enc("mio"));
    expect(r.state.drafts.has("nuovo.docx")).toBe(false);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");
    expect(r.port.discardDraft).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("se un altro documento prende il nome di prima, la sua bozza non viene tolta", async () => {
    const { r } = await inConflict();
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    r.state.files.set(DOC, {
      format: "docx",
      bytes: enc("altro"),
      revision: 2,
      readonly: null,
      missing: [],
      lang: null,
      body_only: false,
    });
    const other = r.sessions.acquire(DOC);
    await other.ready;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dec(r.state.drafts.get("nuovo.docx")!.bytes)).toBe("mio");
    expect(r.port.discardDraft.mock.calls.some(([id]) => id === DOC)).toBe(false);
    expect(r.state.drafts.has(DOC)).toBe(true);
  });

  it("la bozza di un altro documento, già chiuso, col nome di prima non viene tolta", async () => {
    const { r } = await inConflict();
    const gate = deferred();
    const save = r.port.saveDraft.getMockImplementation()!;
    r.port.saveDraft.mockImplementationOnce(async (...args) => {
      await gate.promise;
      return save(...args);
    });
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(r.port.saveDraft).toHaveBeenLastCalledWith("nuovo.docx", "1", enc("mio"));

    r.state.files.set(DOC, {
      format: "docx",
      bytes: enc("altro"),
      revision: 2,
      readonly: null,
      missing: [],
      lang: null,
      body_only: false,
    });
    const other = r.sessions.acquire(DOC);
    await other.ready;
    await r.port.saveDraft(DOC, "2", enc("dell'altro"));
    other.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.sessions.has(DOC)).toBe(false);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("dell'altro");

    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("dell'altro");
    expect(dec(r.state.drafts.get("nuovo.docx")!.bytes)).toBe("mio");
  });

  it("se il motore cade dopo la rinomina, il lavoro si riprende dalla bozza di prima", async () => {
    const { r, lease } = await inConflict();
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    lease.engine.text = "";
    lease.engine.crashed();
    await vi.advanceTimersByTimeAsync(0);
    expect(lease.engine.text).toBe("mio");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dec(r.state.drafts.get("nuovo.docx")!.bytes)).toBe("mio");
    expect(r.state.drafts.has(DOC)).toBe(false);
  });

  it("un documento pulito rinominato non scrive e non toglie bozze", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(r.port.saveDraft).not.toHaveBeenCalled();
    expect(r.port.discardDraft).not.toHaveBeenCalled();
    expect(lease.id()).toBe("nuovo.docx");
  });

  it("rinominato di nuovo mentre si tolgono le bozze di prima, la bozza arriva all'ultimo nome", async () => {
    const { r } = await inConflict();
    const gate = holdDiscard(r);
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(r.port.discardDraft).toHaveBeenCalledWith(DOC, null);
    moveFile(r, "nuovo.docx", "terzo.docx");
    r.sessions.rename("nuovo.docx", "terzo.docx");
    gate.resolve();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dec(r.state.drafts.get("terzo.docx")!.bytes)).toBe("mio");
    expect(r.state.drafts.has(DOC)).toBe(false);
    expect(r.state.drafts.has("nuovo.docx")).toBe(false);
  });

  it("senza motore, rinominato mentre si tolgono le bozze di prima non risulta protetto", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const r = rig();
      const lease = r.sessions.acquire(DOC);
      await lease.ready;
      lease.engine.serialized = { bytes: enc("mio"), copy: 1 };
      r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
      lease.edited("a");
      await vi.advanceTimersByTimeAsync(1_000);
      r.port.readPackage.mockRejectedValueOnce(new Error("disco giù"));
      lease.engine.crashed();
      await vi.advanceTimersByTimeAsync(0);
      expect(lease.error()).not.toBeNull();

      const gate = holdDiscard(r);
      moveFile(r, DOC, "nuovo.docx");
      r.sessions.rename(DOC, "nuovo.docx");
      const unsafe = r.sessions.flushBeforeClose();
      await vi.advanceTimersByTimeAsync(0);
      expect(r.port.discardDraft).toHaveBeenCalledWith(DOC, null);
      moveFile(r, "nuovo.docx", "terzo.docx");
      r.sessions.rename("nuovo.docx", "terzo.docx");
      gate.resolve();
      expect(await unsafe).toEqual(["terzo.docx"]);
      expect(r.state.drafts.has("terzo.docx")).toBe(false);
    } finally {
      warn.mockRestore();
    }
  });

  it("con un comando in viaggio mentre la bozza finisce non risulta protetto", async () => {
    const { r, lease } = await inConflict();
    const gate = holdDiscard(r);
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    const unsafe = r.sessions.flushBeforeClose();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.port.discardDraft).toHaveBeenCalledWith(DOC, null);
    lease.engine.text = "due";
    lease.edited("a");
    await r.sessions.resolveConflict("nuovo.docx", "mine");
    const done = lease.command();
    gate.resolve();
    expect(await unsafe).toEqual(["nuovo.docx"]);
    done();
  });

  it("chiusa mentre la bozza è in volo su un nome di prima, non riparte sul nuovo", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.port.writePackage.mockImplementation(() => new Promise(() => {}));
    const gate = deferred();
    const save = r.port.saveDraft.getMockImplementation()!;
    r.port.saveDraft.mockImplementationOnce(async (...args) => { await gate.promise; return save(...args); });
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(1_000);
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    r.sessions.closeAll();
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.port.saveDraft).toHaveBeenCalledTimes(1);
  });

  it("salvato e subito rinominato, la bozza di prima sparisce", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const slowSave = deferred();
    const write = r.port.writePackage.getMockImplementation()!;
    r.port.writePackage.mockImplementationOnce(async (header, bytes) => { await slowSave.promise; return write(header, bytes); });
    const draftGate = deferred();
    const saveDraft = r.port.saveDraft.getMockImplementation()!;
    r.port.saveDraft.mockImplementationOnce(async (...args) => { await saveDraft(...args); await draftGate.promise; });
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");
    slowSave.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(lease.saveState()).toBe("salvato");
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    draftGate.resolve();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(r.state.drafts.size).toBe(0);
    expect(lease.saveState()).toBe("salvato");
  });

  it("se il nome nuovo ha una bozza di un'altra revisione, il motore caduto riprende il lavoro da quella di prima", async () => {
    const { r, lease } = await inConflict();
    r.state.drafts.set("nuovo.docx", { ...r.state.drafts.get(DOC)!, base: "77", bytes: enc("altrui") });
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    lease.engine.text = "";
    lease.engine.crashed();
    await vi.advanceTimersByTimeAsync(0);
    expect(lease.engine.text).toBe("mio");
  });

  it("un documento rinominato col nome di prima tiene la sua bozza", async () => {
    const { r } = await inConflict();
    const gate = deferred();
    const save = r.port.saveDraft.getMockImplementation()!;
    r.port.saveDraft.mockImplementationOnce(async (...args) => {
      await gate.promise;
      return save(...args);
    });
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(r.port.saveDraft).toHaveBeenLastCalledWith("nuovo.docx", "1", enc("mio"));

    r.state.files.set("altro.docx", {
      format: "docx",
      bytes: enc("altro"),
      revision: 2,
      readonly: null,
      missing: [],
      lang: null,
      body_only: false,
    });
    const other = r.sessions.acquire("altro.docx");
    await other.ready;
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    moveFile(r, "altro.docx", DOC);
    r.sessions.rename("altro.docx", DOC);
    other.engine.text = "secondo";
    other.edited("b");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("secondo");
    other.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.sessions.has(DOC)).toBe(false);

    gate.resolve();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("secondo");
    expect(dec(r.state.drafts.get("nuovo.docx")!.bytes)).toBe("mio");
  });

  it("un nome di prima preso mentre si tolgono le bozze non perde la bozza nuova", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { r } = await inConflict();
      r.port.saveDraft.mockRejectedValueOnce(new Error("disco pieno"));
      moveFile(r, DOC, "nuovo.docx");
      r.sessions.rename(DOC, "nuovo.docx");
      await vi.advanceTimersByTimeAsync(1_000);

      const gate = holdDiscard(r);
      moveFile(r, "nuovo.docx", "terzo.docx");
      r.sessions.rename("nuovo.docx", "terzo.docx");
      await vi.advanceTimersByTimeAsync(1_000);
      expect(r.port.discardDraft).toHaveBeenCalledWith(DOC, null);

      r.state.files.set("nuovo.docx", {
        format: "docx",
        bytes: enc("altro"),
        revision: 2,
        readonly: null,
        missing: [],
        lang: null,
        body_only: false,
      });
      const other = r.sessions.acquire("nuovo.docx");
      await other.ready;
      r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
      other.engine.text = "secondo";
      other.edited("b");
      await vi.advanceTimersByTimeAsync(1_000);
      expect(dec(r.state.drafts.get("nuovo.docx")!.bytes)).toBe("secondo");
      other.release();
      await vi.advanceTimersByTimeAsync(0);
      expect(r.sessions.has("nuovo.docx")).toBe(false);

      gate.resolve();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(dec(r.state.drafts.get("nuovo.docx")!.bytes)).toBe("secondo");
    } finally {
      warn.mockRestore();
    }
  });

  it("salvato e subito rinominato, la bozza di un altro sotto il nome nuovo resta", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    const slowSave = deferred();
    const write = r.port.writePackage.getMockImplementation()!;
    r.port.writePackage.mockImplementationOnce(async (header, bytes) => { await slowSave.promise; return write(header, bytes); });
    const draftGate = deferred();
    const saveDraft = r.port.saveDraft.getMockImplementation()!;
    r.port.saveDraft.mockImplementationOnce(async (...args) => { await saveDraft(...args); await draftGate.promise; });
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");
    slowSave.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(lease.saveState()).toBe("salvato");
    r.state.drafts.set("nuovo.docx", { base: "1", at: "0", bytes: enc("altrui") });
    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    draftGate.resolve();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(r.state.drafts.has(DOC)).toBe(false);
    expect(dec(r.state.drafts.get("nuovo.docx")!.bytes)).toBe("altrui");
  });

  it("salvato, e tornato pulito al nome di prima, la sua bozza vecchia sparisce", async () => {
    const r = rig();
    const lease = r.sessions.acquire(DOC);
    await lease.ready;
    r.port.writePackage.mockRejectedValueOnce(new Error("disco pieno"));
    lease.engine.text = "mio";
    lease.edited("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(lease.saveState()).toBe("fallito");
    expect(dec(r.state.drafts.get(DOC)!.bytes)).toBe("mio");

    moveFile(r, DOC, "nuovo.docx");
    r.sessions.rename(DOC, "nuovo.docx");
    const gate = holdDiscard(r);
    await vi.advanceTimersByTimeAsync(400);
    expect(lease.saveState()).toBe("salvato");
    expect(r.port.discardDraft).toHaveBeenCalledWith("nuovo.docx", null);

    moveFile(r, "nuovo.docx", DOC);
    r.sessions.rename("nuovo.docx", DOC);
    gate.resolve();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(r.state.drafts.size).toBe(0);
  });
});
