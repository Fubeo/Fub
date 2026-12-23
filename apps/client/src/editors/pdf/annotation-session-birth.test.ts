// @vitest-environment happy-dom

// I segni fatti mentre il file `.fubann` sta nascendo: non si perdono mai in
// silenzio. Le sessioni sono quelle vere, il disco è finto, e la creazione del
// file finisce quando lo dice la prova.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const notices = vi.hoisted(() => [] as string[]);
vi.mock("../../ui/notify", () => ({ notify: (message: string) => notices.push(message) }));

import { t } from "../../i18n/strings";
import { DocumentSessionCollection } from "../../state/document-session";
import { Closing, HELD_WAIT_MS, LEAVE_WAIT_MS } from "../../state/document-session-held";
import { fakeApi } from "../../state/document-session-test-support";
import { commitFields, fieldsHold } from "../../state/open-fields";
import { createAnnotationSession, type PdfAnnotationSession } from "./annotation-session";
import type { PdfMarkDraft } from "./annotations";

const PDF = "Libri/Bando.pdf";
const FUBANN = `${PDF}.fubann`;
const EMPTY = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="Bando.pdf">
  <title>Bando</title>
</svg>
`;
const rect = (x: number): PdfMarkDraft => ({ k: "rect", c: "#111111", s: 2, x, y: 10, w: 40, h: 30 });
const lost = (reason: string): string => t("pdf.ann.lost", { doc: "Bando.pdf", reason });

let disk: Map<string, string>;
let vault: string;
let api: ReturnType<typeof fakeApi>;
let host: DocumentSessionCollection;
let made: PdfAnnotationSession[];
/// Le creazioni che aspettano: `resolve` scrive il file e risponde.
let births: { resolve(): void; reject(error: unknown): void }[];

const at = (root: string | null | undefined, id: string): string => `${root ?? vault}:${id}`;
const marks = (): number => (disk.get(at("casa", FUBANN))?.match(/<rect /g) ?? []).length;

function open(over: Partial<Parameters<typeof createAnnotationSession>[0]> = {}): PdfAnnotationSession {
  const session = createAnnotationSession({
    pdfId: PDF,
    host,
    createFile: () =>
      new Promise<void>((resolve, reject) => {
        births.push({
          resolve: () => {
            if (!disk.has(at(null, FUBANN))) disk.set(at(null, FUBANN), EMPTY);
            resolve();
          },
          reject,
        });
      }),
    ...over,
  });
  made.push(session);
  return session;
}

beforeEach(() => {
  vi.useFakeTimers();
  notices.length = 0;
  disk = new Map();
  vault = "casa";
  births = [];
  made = [];
  api = fakeApi();
  api.readDocument = vi.fn(async (id: string, root?: string | null) => {
    const text = disk.get(at(root, id));
    if (text === undefined) throw { kind: "not_found", message: `${id} non c'è` };
    return { text, revision: `rev-${text.length}`, format_id: "fubann", source_kind: "text" as const, text_kind: "source" as const };
  });
  api.writeDocument = vi.fn(async (id: string, text: string, _base: unknown, root?: string | null) => {
    disk.set(at(root, id), text);
    return `rev-${text.length}`;
  });
  host = new DocumentSessionCollection(api, () => vault);
});

afterEach(async () => {
  for (const session of made) session.dispose();
  for (const birth of births) birth.reject(new Error("fine della prova"));
  await vi.advanceTimersByTimeAsync(0);
  expect(fieldsHold()).toBe(false);
  vi.useRealTimers();
});

describe("un segno mentre il file delle annotazioni nasce", () => {
  it("chiusa la scheda, tutti i segni finiscono nel file, e la superficie si stacca dopo", async () => {
    const session = open();
    await session.open();
    void session.add(1, rect(10));
    void session.add(1, rect(80));
    session.dispose();

    births[0]!.resolve();
    await vi.runAllTimersAsync();
    expect(births).toHaveLength(1);
    expect(marks()).toBe(2);
    expect(notices).toEqual([]);
    // Nessuno tiene più la sessione: si chiude come le altre.
    await expect(host.release(FUBANN)).resolves.toMatchObject({ kind: "closed" });
  });

  it("chi chiude Fub o cambia vault lo aspetta, anche a scheda già chiusa, e la ricarica chiede", async () => {
    const session = open();
    await session.open();
    expect(fieldsHold()).toBe(false);
    void session.add(1, rect(10));
    session.dispose();
    expect(fieldsHold()).toBe(true);

    let done = false;
    const leaving = commitFields().then((refused) => {
      done = true;
      return refused;
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(done).toBe(false);
    births[0]!.resolve();
    await expect(leaving).resolves.toEqual([]);
    expect(fieldsHold()).toBe(false);
    // Da qui il segno è un testo sporco come gli altri.
    await expect(host.flushPendingSave()).resolves.toEqual([]);
    expect(marks()).toBe(1);
  });

  it("Annulla prima che il file ci sia toglie l'ultimo segno, e Ripeti lo rimette", async () => {
    const session = open();
    await session.open();
    void session.add(1, rect(10));
    void session.add(1, rect(80));
    const undone = session.undo();
    births[0]!.resolve();
    await expect(undone).resolves.toBe(true);
    expect(session.store.items(1).map((mark) => mark.x)).toEqual([10]);
    await expect(session.redo()).resolves.toBe(true);
    expect(session.store.count()).toBe(2);
  });

  it("un foglietto ancora vuoto non resta se la scheda si è chiusa", async () => {
    const session = open();
    await session.open();
    void session.add(1, { k: "note", c: "menta", x: 20, y: 30, text: "" });
    session.dispose();
    births[0]!.resolve();
    await vi.runAllTimersAsync();
    expect(disk.get(at("casa", FUBANN))).toBe(EMPTY);
    expect(notices).toEqual([]);
  });

  it("se il file non nasce lo dice una volta, e chi chiude si ferma con la ragione", async () => {
    const session = open();
    await session.open();
    const gone = [session.add(1, rect(10)), session.add(1, rect(80))];
    const leaving = commitFields();
    births[0]!.reject(new Error("disco pieno"));
    await expect(Promise.all(gone)).resolves.toEqual([null, null]);
    await expect(leaving).resolves.toEqual([{ doc: "Bando.pdf", reason: "disco pieno" }]);
    expect(notices).toEqual([lost("disco pieno")]);
    // Detto, non tiene più niente: la chiusura dopo passa.
    expect(fieldsHold()).toBe(false);
    // E un segno nuovo riprova.
    const again = session.add(1, rect(10));
    births[1]!.resolve();
    await expect(again).resolves.not.toBeNull();
  });

  it("se il file nasce ma non si rilegge, o non è di Fub, lo dice", async () => {
    const session = open();
    await session.open();
    const unread = session.add(1, rect(10));
    vi.mocked(api.readDocument).mockRejectedValueOnce(new Error("disco staccato"));
    births[0]!.resolve();
    await expect(unread).resolves.toBeNull();
    expect(notices).toEqual([lost("disco staccato")]);

    notices.length = 0;
    disk.set(at("casa", FUBANN), "non è un disegno");
    const foreign = session.add(1, rect(10));
    births[1]!.resolve();
    await expect(foreign).resolves.toBeNull();
    expect(notices).toEqual([lost(t("pdf.ann.lost_file"))]);
    expect(disk.get(at("casa", FUBANN))).toBe("non è un disegno");
  });

  it("un blocco arrivato intanto ferma il segno, e lo dice", async () => {
    const session = open();
    await session.open();
    const blocked = session.add(1, rect(10));
    session.store.setLocked(true);
    births[0]!.resolve();
    await expect(blocked).resolves.toBeNull();
    expect(marks()).toBe(0);
    expect(notices).toEqual([lost(t("pdf.ann.lost_locked"))]);

    // Bloccato a metà del segno: nessun file, e lo stesso avviso.
    notices.length = 0;
    const other = open({ pdfId: "Libri/Altro.pdf" });
    other.store.setLocked(true);
    await expect(other.add(1, rect(10))).resolves.toBeNull();
    expect(births).toHaveLength(1);
    expect(notices).toEqual([t("pdf.ann.lost", { doc: "Altro.pdf", reason: t("pdf.ann.lost_locked") })]);
  });

  it("cambiato il vault intanto, il segno non finisce in un PDF omonimo dell'altro, e lo dice", async () => {
    const session = open();
    await session.open();
    disk.set(at("altro", FUBANN), EMPTY);
    void session.add(1, rect(10));
    session.dispose();
    vault = "altro";
    births[0]!.resolve();
    await vi.runAllTimersAsync();
    expect(disk.get(at("altro", FUBANN))).toBe(EMPTY);
    expect(notices).toEqual([lost(t("pdf.ann.lost_vault"))]);
  });

  it("senza il comando che crea il file lo dice; senza niente da scrivere non lo crea", async () => {
    const without = open({ createFile: undefined });
    await without.open();
    await expect(without.add(1, rect(10))).resolves.toBeNull();
    expect(notices).toEqual([lost(t("pdf.ann.lost_file"))]);

    const session = open();
    await session.open();
    await expect(session.swap(1, new Set(["segno"]), [])).resolves.toEqual([]);
    expect(births).toHaveLength(0);
  });

  it("un host che tace non tiene la finestra per sempre: la prima chiusura lo dice, la seconda esce", async () => {
    const session = open();
    await session.open();
    void session.add(1, rect(10));
    const first = commitFields(HELD_WAIT_MS, new Set(), new Closing());
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS);
    await expect(first).resolves.toEqual([
      { doc: "Bando.pdf", reason: t("document.held_leave", { reason: t("document.held_no_answer") }) },
    ]);
    expect(fieldsHold()).toBe(true);
    const closing = new Closing();
    const second = commitFields(HELD_WAIT_MS, new Set(), closing);
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS);
    await expect(second).resolves.toEqual([]);
    expect(fieldsHold(closing)).toBe(false);
    // Un segno nuovo ha di nuovo tutto il suo tempo.
    void session.add(1, rect(80));
    expect(fieldsHold(closing)).toBe(true);
    // E se l'host risponde, a finestra rimasta aperta, i segni entrano.
    births[0]!.resolve();
    await vi.runAllTimersAsync();
    expect(marks()).toBe(2);
  });

  it("due riquadri che cominciano insieme tengono tutti e due i segni", async () => {
    const one = open();
    const two = open();
    await Promise.all([one.open(), two.open()]);
    void one.add(1, rect(10));
    void two.add(1, rect(80));
    births[0]!.resolve();
    births[1]!.resolve();
    await vi.runAllTimersAsync();
    expect(marks()).toBe(2);
    expect(one.store.count()).toBe(2);
    expect(two.store.count()).toBe(2);
    expect(notices).toEqual([]);
  });

  it("un segno che la sessione rifiuta non resta sulla pagina come se ci fosse", async () => {
    const session = open();
    await session.open();
    const first = session.add(1, rect(10));
    births[0]!.resolve();
    await first;
    host.beginDeletion(FUBANN);
    await expect(session.add(1, rect(80))).resolves.toBeNull();
    expect(session.store.count()).toBe(1);
    expect(notices).toEqual([lost(t("pdf.ann.lost_file"))]);
    // Chi tiene il testo di un foglietto lo sa, e non lo butta.
    const [mark] = session.store.items(1);
    await expect(session.set(1, [{ id: mark!.id, patch: { c: "#222222" } }])).resolves.toBe(false);
    host.cancelDeletion(FUBANN);
  });
});

/// Le annotazioni con un segno solo, già nel file.
async function born(): Promise<PdfAnnotationSession> {
  const session = open();
  await session.open();
  const first = session.add(1, rect(10));
  births[0]!.resolve();
  await first;
  await vi.runAllTimersAsync();
  return session;
}

const removeOutside = (): void => {
  disk.delete(at(null, FUBANN));
  host.handleExternalRemoval(FUBANN);
};
const shown = (session: PdfAnnotationSession): (number | undefined)[] => session.store.items(1).map((mark) => mark.x);

describe("il file delle annotazioni se ne va a PDF aperto", () => {
  it("tolto da fuori svuota la pagina, e il segno dopo fa nascere il file nuovo", async () => {
    const session = await born();
    removeOutside();
    expect(session.store.count()).toBe(0);
    expect(session.store.canUndo()).toBe(false);
    await session.open();
    // Da sé non rinasce: serve un gesto.
    expect(births).toHaveLength(1);
    expect(disk.has(at(null, FUBANN))).toBe(false);

    const next = session.add(1, rect(80));
    births[1]!.resolve();
    await expect(next).resolves.not.toBeNull();
    await vi.runAllTimersAsync();
    expect(shown(session)).toEqual([80]);
    expect(marks()).toBe(1);
    expect(notices).toEqual([]);
  });

  it("cestinato da Fub svuota la pagina, non rinasce da sé, e il segno dopo non si perde", async () => {
    const session = await born();
    await host.delete(FUBANN, async () => {
      disk.delete(at(null, FUBANN));
    });
    expect(session.store.count()).toBe(0);
    await vi.runAllTimersAsync();
    expect(births).toHaveLength(1);
    const next = session.add(1, rect(80));
    births[1]!.resolve();
    await expect(next).resolves.not.toBeNull();
    await vi.runAllTimersAsync();
    expect(marks()).toBe(1);
  });

  it("una cancellazione che non riesce lascia i segni dove sono", async () => {
    const session = await born();
    await host.delete(FUBANN, async () => {
      throw new Error("occupato");
    }).catch(() => undefined);
    expect(shown(session)).toEqual([10]);
    await expect(session.add(1, rect(80))).resolves.not.toBeNull();
    await vi.runAllTimersAsync();
    expect(marks()).toBe(2);
    expect(births).toHaveLength(1);
  });

  /// Un cestino lento, che finisce quando lo dice la prova.
  function slowTrash(): { done: Promise<unknown>; finish(error?: unknown): void } {
    let finish!: (error?: unknown) => void;
    const done = host.delete(FUBANN, () =>
      new Promise<void>((resolve, reject) => {
        finish = (error) => {
          if (error) return reject(error);
          disk.delete(at(null, FUBANN));
          resolve();
        };
      }),
    ).catch(() => undefined);
    return { done, finish: (error) => finish(error) };
  }

  it("un gesto durante un cestino che poi non riesce non porta via i segni", async () => {
    const session = await born();
    const [mark] = session.store.items(1);
    const trash = slowTrash();
    await expect(session.undo()).resolves.toBe(false);
    await expect(session.del(1, new Set([mark!.id]))).resolves.toBe(false);
    await expect(session.set(1, [{ id: mark!.id, patch: { c: "#222222" } }])).resolves.toBe(false);
    trash.finish(new Error("occupato"));
    await trash.done;
    await vi.runAllTimersAsync();
    expect(shown(session)).toEqual([10]);
    expect(births).toHaveLength(1);
    await expect(session.undo()).resolves.toBe(true);
    expect(session.store.count()).toBe(0);
  });

  it("un segno nuovo durante un cestino che poi non riesce: i segni di prima tornano da soli", async () => {
    const session = await born();
    const trash = slowTrash();
    const made = session.add(1, rect(80));
    births[1]!.reject(new Error("occupato"));
    await expect(made).resolves.toBeNull();
    trash.finish(new Error("occupato"));
    await trash.done;
    await vi.runAllTimersAsync();
    expect(shown(session)).toEqual([10]);
    expect(notices).toEqual([lost("occupato")]);
  });

  it("un segno nuovo durante un cestino che riesce lo dice nella lingua di chi legge", async () => {
    const session = await born();
    const trash = slowTrash();
    const made = session.add(1, rect(80));
    births[1]!.resolve();
    await vi.advanceTimersByTimeAsync(0);
    trash.finish();
    await expect(made).resolves.toBeNull();
    await trash.done;
    expect(notices).toEqual([lost(t("pdf.ann.lost_gone"))]);
    expect(session.store.count()).toBe(0);
  });

  it("tolto e rimesso, la pagina torna al file e il segno dopo ci entra", async () => {
    const session = await born();
    const text = disk.get(at(null, FUBANN))!;
    removeOutside();
    await session.open();
    disk.set(at(null, FUBANN), text);
    await session.open();
    expect(shown(session)).toEqual([10]);
    await expect(session.add(1, rect(80))).resolves.not.toBeNull();
    await vi.runAllTimersAsync();
    expect(marks()).toBe(2);
    expect(births).toHaveLength(1);
    expect(notices).toEqual([]);
  });

  it("rinominato il file, il segno dopo ne fa nascere uno nuovo e non tocca quello rinominato", async () => {
    const session = await born();
    const moved = "Libri/Altro.pdf.fubann";
    disk.set(at(null, moved), disk.get(at(null, FUBANN))!);
    disk.delete(at(null, FUBANN));
    host.rename(FUBANN, moved);
    // La rinomina non è una rimozione: i segni restano finché non si scrive.
    expect(shown(session)).toEqual([10]);
    const before = disk.get(at(null, moved));
    const next = session.add(1, rect(80));
    births[1]!.resolve();
    await expect(next).resolves.not.toBeNull();
    await vi.runAllTimersAsync();
    expect(shown(session)).toEqual([80]);
    expect(marks()).toBe(1);
    expect(disk.get(at(null, moved))).toBe(before);
    expect(notices).toEqual([]);
  });

  it("chiusa la scheda, togliere il file non fa niente", async () => {
    const session = await born();
    session.dispose();
    const changes = vi.fn();
    session.store.subscribe(changes);
    removeOutside();
    await vi.runAllTimersAsync();
    expect(changes).not.toHaveBeenCalled();
    expect(births).toHaveLength(1);
    expect(notices).toEqual([]);
  });
});

describe("l'ordine e l'annulla dei segni", () => {
  it("una lettura che finisce mentre il file nasce non fa passare avanti il secondo segno", async () => {
    const session = open();
    await session.open();
    disk.set(at(null, FUBANN), EMPTY);
    let go!: () => void;
    const gate = new Promise<void>((resolve) => {
      go = resolve;
    });
    const real = vi.mocked(api.readDocument).getMockImplementation()!;
    vi.mocked(api.readDocument).mockImplementationOnce(async (...args) => {
      await gate;
      return real(...args);
    });
    const reading = session.open();
    const first = session.add(1, rect(10));
    go();
    await reading;
    const second = session.add(1, rect(80));
    births[0]!.resolve();
    await Promise.all([first, second]);
    expect(shown(session)).toEqual([10, 80]);
    await expect(session.undo()).resolves.toBe(true);
    expect(shown(session)).toEqual([10]);
  });

  it("un gesto rifiutato non lascia un passo d'annulla, e non toglie il Ripeti", async () => {
    const session = await born();
    host.beginDeletion(FUBANN);
    await expect(session.add(1, rect(80))).resolves.toBeNull();
    host.cancelDeletion(FUBANN);
    await expect(session.undo()).resolves.toBe(true);
    expect(session.store.count()).toBe(0);
    expect(session.store.canUndo()).toBe(false);
    host.beginDeletion(FUBANN);
    await session.add(1, rect(80));
    host.cancelDeletion(FUBANN);
    await expect(session.redo()).resolves.toBe(true);
    expect(shown(session)).toEqual([10]);
  });

  it("una cancellazione o un Annulla rifiutati lasciano segni e passi com'erano", async () => {
    const session = await born();
    const [mark] = session.store.items(1);
    host.beginDeletion(FUBANN);
    await expect(session.del(1, new Set([mark!.id]))).resolves.toBe(false);
    host.cancelDeletion(FUBANN);
    await expect(session.undo()).resolves.toBe(true);
    expect(session.store.count()).toBe(0);
    await session.redo();
    host.beginDeletion(FUBANN);
    await expect(session.undo()).resolves.toBe(false);
    host.cancelDeletion(FUBANN);
    expect(shown(session)).toEqual([10]);
    expect(session.store.canRedo()).toBe(false);
    await expect(session.undo()).resolves.toBe(true);
    expect(session.store.count()).toBe(0);
  });

  it("mentre il file nasce i pulsanti dicono ciò che la tastiera fa, e si ridisegnano", async () => {
    const session = open();
    await session.open();
    const states: string[] = [];
    session.onHistory(() => states.push(`${session.canUndo()} ${session.canRedo()}`));
    expect(session.canUndo()).toBe(false);
    const first = session.add(1, rect(10));
    const undone = session.undo();
    const redone = session.redo();
    // Niente da rifare: la pressione di troppo non conta.
    const extra = session.redo();
    expect(states).toEqual(["true false", "false true", "true false", "true false"]);
    births[0]!.resolve();
    await expect(Promise.all([undone, redone, extra])).resolves.toEqual([true, true, false]);
    await first;
    expect(session.canUndo()).toBe(true);
    expect(shown(session)).toEqual([10]);

    // Se il file non nasce, si rispengono.
    const other = open({ pdfId: "Libri/Altro.pdf" });
    await other.open();
    const paint = vi.fn();
    const lostMark = other.add(1, rect(10));
    other.onHistory(paint);
    expect(other.canUndo()).toBe(true);
    births[1]!.reject(new Error("disco pieno"));
    await lostMark;
    expect(other.canUndo()).toBe(false);
    expect(paint).toHaveBeenCalled();
  });

  it("il file nasce nel vault in cui è nato il gesto", async () => {
    const asked: (string | undefined)[] = [];
    const session = open({
      createFile: async (_pdf, root) => {
        asked.push(root);
      },
    });
    await session.open();
    await session.add(1, rect(10));
    expect(asked).toEqual(["casa"]);
  });
});
