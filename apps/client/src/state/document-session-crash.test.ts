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
