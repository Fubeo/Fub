// Chiudere l'app mentre un salvataggio è in volo, e riaprirla (IMP-1801,
// IMP-621). Un kernel finto tiene file e bozze come il vero: la revisione è
// l'impronta del testo (`Revision::of`), una scrittura con una base che non è
// quella del disco è un conflitto, e la lista delle bozze riconosce il
// salvataggio andato a segno (`saving`) come fa `Drafts::base_on_disk`.
//
// Il «crash» è una porta che smette di rispondere: niente si chiude, nessun
// timer arriva in fondo, e la collezione nuova vede solo ciò che il kernel ha.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DRAFT_MS, DocumentSessionCollection, type DocumentSessionApi } from "./document-session";
import { caseOf, toRecover } from "./drafts";
import { LEAVE_WAIT_MS } from "./document-session-held";
import { acceptText } from "./document-session-test-support";
import { textRevision } from "./text-revision";
import type { DocumentSource, DraftInfo, PluginError, WriteBase } from "../host/contract";

const SAVE_MS = 400;
const DOC = "Home.md";

interface StoredDraft {
  readonly text: string;
  readonly base: string | null;
  readonly saving: string | null;
  readonly at: number;
}

interface Kernel {
  readonly disk: Map<string, string>;
  readonly drafts: Map<string, StoredDraft>;
  /// Come finisce la prossima scrittura del file: risponde, va a segno e non
  /// risponde più (il processo muore durante il lavoro dopo la scrittura), o
  /// non arriva mai al disco (muore mentre aspetta il turno).
  writes: "answer" | "land-then-hang" | "hang-before";
  /// L'anagrafe non ha ancora l'impronta del file (riletto dopo il crash).
  staleIndex: boolean;
  failDiscard: number;
}

function kernel(files: Record<string, string>): Kernel {
  return {
    disk: new Map(Object.entries(files)),
    drafts: new Map(),
    writes: "answer",
    staleIndex: false,
    failDiscard: 0,
  };
}

const never = <T>(): Promise<T> => new Promise<T>(() => {});

/** Una connessione al kernel, che `crash()` spegne. */
function connect(k: Kernel) {
  let alive = true;
  const read = async (id: string): Promise<DocumentSource> => {
    if (!alive) return never();
    const text = k.disk.get(id);
    if (text === undefined) throw { kind: "not_found", message: id } satisfies PluginError;
    return { text, revision: textRevision(text), format_id: "markdown", source_kind: "text", text_kind: "source" };
  };
  const api: DocumentSessionApi = {
    readDocument: vi.fn(read),
    openDocument: vi.fn((id: string) => read(id)),
    writeDocument: vi.fn(async (id: string, text: string, base: WriteBase) => {
      if (!alive) return never<string>();
      if (k.writes === "hang-before") return never<string>();
      const now = k.disk.get(id);
      if (base.kind === "descends_from" && (now === undefined || textRevision(now) !== base.value)) {
        throw { kind: "conflict", message: `${id} è cambiato sul disco` } satisfies PluginError;
      }
      k.disk.set(id, text);
      if (k.writes === "land-then-hang") return never<string>();
      return textRevision(text);
    }),
    resourceWrite: vi.fn(async () => ({ revision: "rev-byte" })),
    saveDraft: vi.fn(async (id: string, text: string, base: string | null, _vault?: string | null, saving?: string) => {
      if (!alive) return never<void>();
      k.drafts.set(id, { text, base, saving: saving ?? null, at: Date.now() });
    }),
    discardDraft: vi.fn(async (id: string) => {
      if (!alive) return never<void>();
      if (k.failDiscard > 0) {
        k.failDiscard--;
        throw { kind: "internal", message: "draft not discarded: disco pieno" } satisfies PluginError;
      }
      k.drafts.delete(id);
    }),
    documentClosed: vi.fn(async () => {}),
  };
  return { api, crash: () => { alive = false; vi.clearAllTimers(); } };
}

/** La risposta della query `drafts`, con la regola del kernel su `saving`. */
function listDrafts(k: Kernel): DraftInfo[] {
  return [...k.drafts].map(([doc, d]) => {
    const disk = k.disk.get(doc);
    const onDisk = disk === undefined ? null : textRevision(disk);
    const landed = d.saving !== null && d.saving === onDisk;
    return {
      doc,
      at: d.at,
      base: landed ? d.saving : d.base,
      exists: disk !== undefined,
      current: k.staleIndex ? null : onDisk,
      text: d.text,
    };
  });
}

/** La riapertura, come la fa `recoverDrafts`, e i salvataggi che ne seguono. */
async function reopen(k: Kernel) {
  k.writes = "answer";
  const { api } = connect(k);
  const sessions = new DocumentSessionCollection(api);
  const rejoined = sessions.rejoin(await sessions.withoutSuperseded(toRecover(listDrafts(k))));
  for (const found of rejoined) await sessions.flush(found.doc);
  await vi.advanceTimersByTimeAsync(0);
  return { api, sessions, rejoined };
}

async function type(sessions: DocumentSessionCollection, text: string, wait: number): Promise<void> {
  acceptText(sessions, DOC, text);
  await vi.advanceTimersByTimeAsync(wait);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("chiusura durante un salvataggio, e riapertura (IMP-1801)", () => {
  it("bozza scritta durante il salvataggio, file già scritto: riapre senza conflitto e salva il testo più nuovo", async () => {
    const k = kernel({ [DOC]: "uno\n" });
    const first = connect(k);
    const sessions = new DocumentSessionCollection(first.api);
    await sessions.read(DOC);
    k.writes = "land-then-hang";
    await type(sessions, "uno due\n", SAVE_MS);
    expect(k.disk.get(DOC)).toBe("uno due\n");
    await type(sessions, "uno due tre\n", DRAFT_MS);
    expect(k.drafts.get(DOC)?.text).toBe("uno due tre\n");
    first.crash();

    const { sessions: next, rejoined } = await reopen(k);
    expect(rejoined.map(caseOf)).toEqual(["intatta"]);
    expect(next.inspect(DOC)).toMatchObject({ result: "ok", dirty: false, text: "uno due tre\n" });
    expect(k.disk.get(DOC)).toBe("uno due tre\n");
    expect(k.drafts.has(DOC)).toBe(false);
  });

  it("bozza scritta durante il salvataggio, file mai scritto: riapre senza conflitto", async () => {
    const k = kernel({ [DOC]: "uno\n" });
    const first = connect(k);
    const sessions = new DocumentSessionCollection(first.api);
    await sessions.read(DOC);
    k.writes = "hang-before";
    await type(sessions, "uno due\n", SAVE_MS);
    await type(sessions, "uno due tre\n", DRAFT_MS);
    expect(k.disk.get(DOC)).toBe("uno\n");
    first.crash();

    const { sessions: next } = await reopen(k);
    expect(next.inspect(DOC)).toMatchObject({ result: "ok", dirty: false });
    expect(k.disk.get(DOC)).toBe("uno due tre\n");
    expect(k.drafts.has(DOC)).toBe(false);
  });

  it("bozza più vecchia del salvataggio andato a segno: si toglie, il file resta il più nuovo", async () => {
    const k = kernel({ [DOC]: "a\n" });
    const first = connect(k);
    const sessions = new DocumentSessionCollection(first.api);
    await sessions.read(DOC);
    // Battute ogni 300 ms: la bozza parte a 1 s, il salvataggio dopo la pausa.
    for (const text of ["a b\n", "a b c\n", "a b c d\n", "a b c d e\n"]) await type(sessions, text, 300);
    expect(k.drafts.get(DOC)?.text).toBe("a b c d e\n");
    k.writes = "land-then-hang";
    await type(sessions, "a b c d e f\n", SAVE_MS);
    expect(k.disk.get(DOC)).toBe("a b c d e f\n");
    first.crash();

    const { sessions: next, rejoined } = await reopen(k);
    expect(rejoined).toEqual([]);
    expect(next.inspect(DOC)).toBeUndefined();
    expect(k.disk.get(DOC)).toBe("a b c d e f\n");
    expect(k.drafts.has(DOC)).toBe(false);
  });

  it("l'anagrafe senza impronta non fa sembrare divergente una bozza su un file intatto", async () => {
    const k = kernel({ [DOC]: "uno\n" });
    k.drafts.set(DOC, { text: "uno e mezzo\n", base: textRevision("uno\n"), saving: null, at: 1 });
    k.staleIndex = true;
    const { sessions, rejoined } = await reopen(k);
    expect(rejoined.map(caseOf)).toEqual(["intatta"]);
    expect(sessions.inspect(DOC)).toMatchObject({ result: "ok", dirty: false });
    expect(k.disk.get(DOC)).toBe("uno e mezzo\n");
  });
});

describe("un conflitto vero si risolve una volta sola (IMP-1801)", () => {
  /** Una bozza su «uno», e il file cambiato da fuori mentre l'app era chiusa. */
  async function realConflict() {
    const k = kernel({ [DOC]: "da fuori\n" });
    k.drafts.set(DOC, { text: "il mio testo\n", base: textRevision("uno\n"), saving: null, at: 1 });
    const opened = await reopen(k);
    expect(opened.rejoined.map(caseOf)).toEqual(["divergente"]);
    expect(opened.sessions.inspect(DOC)).toMatchObject({ result: "conflitto", dirty: true, text: "il mio testo\n" });
    return { k, ...opened };
  }

  it("«Usa la versione su disco» toglie la bozza: la riapertura non ha più niente", async () => {
    const { k, sessions } = await realConflict();
    const kept: string[] = [];
    const outcome = await sessions.resolveConflict(DOC, "theirs", async (text) => { kept.push(text); });
    expect(outcome).toMatchObject({ kind: "discarded", reload: { kind: "reloaded" }, kept: true });
    expect(kept).toEqual(["il mio testo\n"]);
    expect(sessions.inspect(DOC)).toMatchObject({ result: "ok", dirty: false, text: "da fuori\n" });
    expect(k.drafts.has(DOC)).toBe(false);

    const again = await reopen(k);
    expect(again.rejoined).toEqual([]);
    expect(k.disk.get(DOC)).toBe("da fuori\n");
  });

  it("se la bozza non si toglie la scelta non passa: il testo resta, il conflitto resta, e si sa", async () => {
    const { k, sessions } = await realConflict();
    k.failDiscard = 1;
    const outcome = await sessions.resolveConflict(DOC, "theirs");
    expect(outcome).toMatchObject({ kind: "draft-failed" });
    expect(sessions.inspect(DOC)).toMatchObject({ result: "conflitto", dirty: true, text: "il mio testo\n" });
    expect(k.drafts.get(DOC)?.text).toBe("il mio testo\n");
    expect(k.disk.get(DOC)).toBe("da fuori\n");

    // Ripetuta, la scelta passa e non torna più.
    expect(await sessions.resolveConflict(DOC, "theirs")).toMatchObject({ kind: "discarded", reload: { kind: "reloaded" } });
    expect(k.drafts.has(DOC)).toBe(false);
    expect((await reopen(k)).rejoined).toEqual([]);
  });

  it("una battuta mentre la bozza si toglie tiene il conflitto aperto e rimette la bozza", async () => {
    const { k, api, sessions } = await realConflict();
    let release = (): void => {};
    vi.mocked(api.discardDraft).mockImplementationOnce(async (id: string) => {
      await new Promise<void>((resolve) => { release = resolve; });
      k.drafts.delete(id);
    });
    const resolving = sessions.resolveConflict(DOC, "theirs");
    await vi.advanceTimersByTimeAsync(0);
    acceptText(sessions, DOC, "il mio testo, ancora\n");
    release();
    expect(await resolving).toMatchObject({ kind: "discarded", reload: { kind: "stale" } });
    expect(sessions.inspect(DOC)).toMatchObject({ result: "conflitto", dirty: true, text: "il mio testo, ancora\n" });
    await vi.advanceTimersByTimeAsync(DRAFT_MS);
    expect(k.drafts.get(DOC)?.text).toBe("il mio testo, ancora\n");
  });

  it("una rinomina mentre il salvataggio aspetta la bozza non rifà il file col nome di prima", async () => {
    const { k, api, sessions } = await realConflict();
    acceptText(sessions, DOC, "il mio testo, ancora\n");
    let release = (): void => {};
    vi.mocked(api.saveDraft).mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
    vi.mocked(api.writeDocument).mockClear();
    const mine = sessions.resolveConflict(DOC, "mine");
    await vi.advanceTimersByTimeAsync(0);
    expect(api.saveDraft).toHaveBeenCalled();
    expect(api.writeDocument).not.toHaveBeenCalled();

    await sessions.renameManyKeepingBuffers([[DOC, "Casa.md"]], async () => {
      k.disk.set("Casa.md", k.disk.get(DOC)!);
      k.disk.delete(DOC);
      return [];
    });
    release();
    await mine;
    await vi.advanceTimersByTimeAsync(SAVE_MS);
    expect([...k.disk]).toEqual([["Casa.md", "il mio testo, ancora\n"]]);
    expect(sessions.inspect("Casa.md")).toMatchObject({ result: "ok", dirty: false });
  });

  describe("chiusa mentre il salvataggio aspetta la bozza", () => {
    /** Il salvataggio di `text` fermo dietro la sua bozza, che `land` fa arrivare. */
    async function waiting(at: Awaited<ReturnType<typeof realConflict>>, save: () => Promise<unknown>) {
      const { k, api } = at;
      let land = (): void => {};
      vi.mocked(api.saveDraft).mockImplementationOnce(async (id, text, base, _vault, saving) => {
        await new Promise<void>((resolve) => { land = resolve; });
        k.drafts.set(id, { text, base, saving: saving ?? null, at: 2 });
      });
      vi.mocked(api.writeDocument).mockClear();
      const saving = save();
      await vi.advanceTimersByTimeAsync(0);
      expect(api.saveDraft).toHaveBeenCalled();
      expect(api.writeDocument).not.toHaveBeenCalled();
      return async () => {
        land();
        await saving;
        await vi.advanceTimersByTimeAsync(0);
      };
    }

    /** Il kernel sposta il file, e la bozza che trova. */
    async function renamed(k: Kernel, sessions: DocumentSessionCollection, from: string, to: string) {
      await sessions.renameManyKeepingBuffers([[from, to]], async () => {
        k.disk.set(to, k.disk.get(from)!);
        k.disk.delete(from);
        const draft = k.drafts.get(from);
        if (draft) k.drafts.set(to, draft);
        k.drafts.delete(from);
        return [];
      });
    }

    async function mine() {
      const at = await realConflict();
      acceptText(at.sessions, DOC, "il mio testo, ancora\n");
      return { ...at, land: await waiting(at, () => at.sessions.resolveConflict(DOC, "mine")) };
    }

    /** Un salvataggio qualunque, con una bozza più vecchia già scritta. */
    async function ordinary() {
      const at = await realConflict();
      await at.sessions.resolveConflict(DOC, "mine");
      await type(at.sessions, "due\n", 0);
      await at.sessions.flushDraft(DOC);
      acceptText(at.sessions, DOC, "due, ancora\n");
      return { ...at, land: await waiting(at, () => at.sessions.flush(DOC)) };
    }

    it("«Mantieni il mio testo» e una rinomina: il testo va nel file col nome nuovo", async () => {
      const { k, sessions, land } = await mine();
      await renamed(k, sessions, DOC, "Casa.md");
      sessions.closeAll();
      await land();
      expect([...k.disk]).toEqual([["Casa.md", "il mio testo, ancora\n"]]);
    });

    it("un salvataggio qualunque e una rinomina: il testo va nel file col nome nuovo", async () => {
      const { k, sessions, land } = await ordinary();
      await renamed(k, sessions, DOC, "Casa.md");
      sessions.closeAll();
      await land();
      expect([...k.disk]).toEqual([["Casa.md", "due, ancora\n"]]);
    });

    it("rinominata e cambiata da fuori: il file resta com'è, il testo è nella bozza del nome nuovo", async () => {
      const { k, sessions, land } = await ordinary();
      await renamed(k, sessions, DOC, "Casa.md");
      sessions.closeAll();
      k.disk.set("Casa.md", "un'altra mano\n");
      await land();
      expect([...k.disk]).toEqual([["Casa.md", "un'altra mano\n"]]);
      expect(k.drafts.get("Casa.md")?.text).toBe("due, ancora\n");
    });

    it("senza rinomina scrive il suo file", async () => {
      const { k, sessions, land } = await mine();
      sessions.closeAll();
      await land();
      expect([...k.disk]).toEqual([[DOC, "il mio testo, ancora\n"]]);
    });

    it("chiusa scartando il testo: il file resta com'è e la bozza se ne va", async () => {
      const { k, sessions, land } = await ordinary();
      sessions.discardUnsaved(DOC);
      await land();
      expect([...k.disk]).toEqual([[DOC, "il mio testo\n"]]);
      expect(k.drafts.has(DOC)).toBe(false);
    });

    /** Il documento riaperto nella stessa collezione, dopo aver aspettato al più `ms`. */
    async function openedAgain(sessions: DocumentSessionCollection, ms: number) {
      const reading = sessions.read(DOC);
      await vi.advanceTimersByTimeAsync(ms);
      return reading;
    }

    /** Gli avvisi di un testo che una sessione chiusa non ha potuto lasciare. */
    function lost(sessions: DocumentSessionCollection): string[] {
      const told: string[] = [];
      sessions.subscribe((event) => { if (event.kind === "save-failed" && event.left) told.push(event.id); });
      return told;
    }

    for (const [name, make] of [["«Mantieni il mio testo»", mine], ["un salvataggio qualunque", ordinary]] as const) {
      it(`${name}: scrive l'ultimo testo, non quello di quando ha cominciato ad aspettare`, async () => {
        const { k, sessions, land } = await make();
        acceptText(sessions, DOC, "più nuovo\n");
        sessions.closeAll();
        await land();
        expect([...k.disk]).toEqual([[DOC, "più nuovo\n"]]);
        expect(k.drafts.has(DOC)).toBe(false);
      });

      it(`${name}, e un cambio da fuori dopo la chiusura: il file resta com'è, il testo è in bozza`, async () => {
        const { k, sessions, land } = await make();
        sessions.closeAll();
        k.disk.set(DOC, "un'altra mano\n");
        await land();
        expect([...k.disk]).toEqual([[DOC, "un'altra mano\n"]]);
        expect(listDrafts(k).map((draft) => [draft.text, caseOf(draft)])).toEqual([[name.startsWith("«") ? "il mio testo, ancora\n" : "due, ancora\n", "divergente"]]);
      });

      it(`${name}: chi riapre il documento aspetta, e parte da quel testo`, async () => {
        const { sessions, land } = await make();
        const last = sessions.text(DOC);
        sessions.closeAll();
        const reading = sessions.read(DOC);
        await vi.advanceTimersByTimeAsync(0);
        expect(sessions.get(DOC)).toBeUndefined();
        await land();
        expect(await reading).toBe(last);
      });

      it(`${name}: oltre l'attesa la sessione nuova che ha salvato resta com'è, e il testo di prima si dice`, async () => {
        const { k, sessions, land } = await make();
        const told = lost(sessions);
        sessions.closeAll();
        await openedAgain(sessions, LEAVE_WAIT_MS);
        acceptText(sessions, DOC, "sessione nuova\n");
        await sessions.flush(DOC);
        await land();
        expect([...k.disk]).toEqual([[DOC, "sessione nuova\n"]]);
        expect(sessions.inspect(DOC)).toMatchObject({ result: "ok", dirty: false, text: "sessione nuova\n" });
        expect(told).toEqual([DOC]);
      });

      it(`${name}: oltre l'attesa la bozza della sessione nuova resta la sua`, async () => {
        const { k, sessions, land } = await make();
        const told = lost(sessions);
        sessions.closeAll();
        await openedAgain(sessions, LEAVE_WAIT_MS);
        acceptText(sessions, DOC, "sessione nuova\n");
        await sessions.flushDraft(DOC);
        await land();
        expect(k.disk.get(DOC)).not.toContain("ancora");
        expect(k.drafts.get(DOC)?.text).toBe("sessione nuova\n");
        expect(told).toEqual([DOC]);
      });

      it(`${name} e una rinomina, con la bozza arrivata sotto il nome di prima: il nome di prima non rinasce`, async () => {
        const { k, sessions, land } = await make();
        const last = sessions.text(DOC)!;
        await renamed(k, sessions, DOC, "Casa.md");
        await land();
        expect(k.drafts.has(DOC)).toBe(false);
        await vi.advanceTimersByTimeAsync(DRAFT_MS);
        await reopen(k);
        expect([...k.disk]).toEqual([["Casa.md", last]]);
      });
    }

    it("la scrittura lenta di una sessione chiusa fallisce: la bozza della sessione nuova resta la sua", async () => {
      const { k, api, sessions, land } = await ordinary();
      const told = lost(sessions);
      sessions.closeAll();
      let fail = (): void => {};
      vi.mocked(api.writeDocument).mockImplementationOnce(() => new Promise<string>((_, reject) => {
        fail = () => reject({ kind: "conflict", message: "x" });
      }));
      const landed = land();
      await openedAgain(sessions, LEAVE_WAIT_MS);
      acceptText(sessions, DOC, "sessione nuova\n");
      await sessions.flushDraft(DOC);
      fail();
      await landed;
      expect(k.drafts.get(DOC)?.text).toBe("sessione nuova\n");
      expect(told).toEqual([DOC]);
    });

    it("chiusa mentre il file si scrive, e la scrittura fallisce: l'ultimo testo è in bozza", async () => {
      const { k, api, sessions } = await realConflict();
      await sessions.resolveConflict(DOC, "mine");
      acceptText(sessions, DOC, "tre\n");
      let fail = (): void => {};
      vi.mocked(api.writeDocument).mockImplementationOnce(() => new Promise<string>((_, reject) => {
        fail = () => reject({ kind: "io", message: "disco pieno" });
      }));
      const saving = sessions.flush(DOC);
      await vi.advanceTimersByTimeAsync(0);
      sessions.closeAll();
      fail();
      await saving;
      await vi.advanceTimersByTimeAsync(0);
      expect(k.drafts.get(DOC)?.text).toBe("tre\n");
    });

    it("chiusa mentre il file si scrive, con testo più nuovo: nel file va quello", async () => {
      const { k, api, sessions } = await realConflict();
      await sessions.resolveConflict(DOC, "mine");
      acceptText(sessions, DOC, "tre\n");
      let write = (): void => {};
      vi.mocked(api.writeDocument).mockImplementationOnce((id, text) => new Promise<string>((resolve) => {
        write = () => { k.disk.set(id, text); resolve(textRevision(text)); };
      }));
      const saving = sessions.flush(DOC);
      await vi.advanceTimersByTimeAsync(0);
      acceptText(sessions, DOC, "tre, ancora\n");
      sessions.closeAll();
      write();
      await saving;
      await vi.advanceTimersByTimeAsync(0);
      expect([...k.disk]).toEqual([[DOC, "tre, ancora\n"]]);
      expect(k.drafts.has(DOC)).toBe(false);
    });

    it("una nota mai nata, e il file creato da un altro dopo la chiusura: resta il suo, il testo è in bozza", async () => {
      const k = kernel({});
      const { api } = connect(k);
      const sessions = new DocumentSessionCollection(api);
      k.drafts.set(DOC, { text: "bozza\n", base: null, saving: null, at: 1 });
      sessions.rejoin(toRecover(listDrafts(k)));
      acceptText(sessions, DOC, "bozza, ancora\n");
      const land = await waiting({ k, api, sessions, rejoined: [] }, () => sessions.flush(DOC));
      sessions.closeAll();
      k.disk.set(DOC, "un'altra mano\n");
      await land();
      expect([...k.disk]).toEqual([[DOC, "un'altra mano\n"]]);
      expect(listDrafts(k).map((draft) => [draft.text, caseOf(draft)])).toEqual([["bozza, ancora\n", "incerta"]]);
    });

    it("il recupero aspetta la bozza di chi si sta chiudendo", async () => {
      const { k, sessions, land } = await ordinary();
      sessions.closeAll();
      k.disk.set(DOC, "un'altra mano\n");
      let ready = false;
      const waiting = sessions.leftSettled().then(() => { ready = true; });
      await vi.advanceTimersByTimeAsync(0);
      expect(ready).toBe(false);
      await land();
      await waiting;
      expect(k.drafts.get(DOC)?.text).toBe("due, ancora\n");
    });

    it("«Mantieni il mio testo» su una bozza senza base, e il file cancellato nell'attesa: non si rifà da sé", async () => {
      const k = kernel({ [DOC]: "da fuori\n" });
      k.drafts.set(DOC, { text: "il mio testo\n", base: null, saving: null, at: 1 });
      const opened = await reopen(k);
      expect(opened.rejoined.map(caseOf)).toEqual(["incerta"]);
      acceptText(opened.sessions, DOC, "il mio testo, ancora\n");
      const land = await waiting({ k, ...opened }, () => opened.sessions.resolveConflict(DOC, "mine"));
      k.disk.delete(DOC);
      opened.sessions.closeAll();
      await land();
      expect([...k.disk]).toEqual([]);
      expect(listDrafts(k).map((draft) => [draft.text, caseOf(draft)])).toEqual([["il mio testo, ancora\n", "orfana"]]);
    });

    for (const when of ["prima della chiusura", "dopo la chiusura"]) {
      it(`«Mantieni il mio testo» e il file cancellato da fuori ${when}: non si rifà da sé, il testo è una bozza`, async () => {
        const { k, sessions, land } = await mine();
        k.disk.delete(DOC);
        if (when === "prima della chiusura") {
          const removing = sessions.handleExternalRemoval(DOC);
          await vi.advanceTimersByTimeAsync(5_000);
          await removing;
        }
        sessions.closeAll();
        await land();
        expect([...k.disk]).toEqual([]);
        expect(k.drafts.get(DOC)?.text).toBe("il mio testo, ancora\n");
        expect(listDrafts(k).map(caseOf), "la bozza sa che la nota c'era").toEqual(["orfana"]);
      });
    }
  });

  it("«Mantieni il mio testo» che non si scrive, poi il file cancellato: la riapertura non lo rifà", async () => {
    const { k, api, sessions } = await realConflict();
    acceptText(sessions, DOC, "il mio testo, ancora\n");
    vi.mocked(api.writeDocument).mockRejectedValueOnce({ kind: "io", message: "disco pieno" });
    await sessions.resolveConflict(DOC, "mine");
    await vi.advanceTimersByTimeAsync(0);
    expect(k.drafts.get(DOC)?.text).toBe("il mio testo, ancora\n");
    vi.clearAllTimers();
    k.disk.delete(DOC);
    expect(listDrafts(k).map(caseOf)).toEqual(["orfana"]);
    await reopen(k);
    expect([...k.disk]).toEqual([]);
  });

  it("«Mantieni il mio testo» scrive il file e toglie la bozza: la riapertura non ha più niente", async () => {
    const { k, sessions } = await realConflict();
    expect(await sessions.resolveConflict(DOC, "mine")).toEqual({ kind: "kept" });
    expect(sessions.inspect(DOC)).toMatchObject({ result: "ok", dirty: false });
    expect(k.disk.get(DOC)).toBe("il mio testo\n");
    await vi.advanceTimersByTimeAsync(0);
    expect(k.drafts.has(DOC)).toBe(false);
    expect((await reopen(k)).rejoined).toEqual([]);
  });
});
