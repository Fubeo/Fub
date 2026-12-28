// @vitest-environment happy-dom

// Chiudere Fub (o ricaricare la pagina) mentre il motore di un documento Word
// ha ancora dei comandi da eseguire. La guardia, le sessioni, la superficie e la
// tastiera sono vere; finto è solo il worker, che qui risponde piano, tace o cade.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  close: null as null | (() => Promise<boolean>),
  freeze: (_frozen: boolean): void => {},
  sessions: null as unknown,
}));

vi.mock("../host/ipc", async (original) => ({
  ...(await original<typeof import("../host/ipc")>()),
  onClose: (handler: () => Promise<boolean>) => {
    world.close = handler;
    return Promise.resolve(() => {});
  },
}));
vi.mock("./document-controller", () => ({
  freezeDocumentSurfaces: (frozen: boolean) => world.freeze(frozen),
  showHeldDocuments: () => Promise.resolve(),
}));
vi.mock("./document-windows", () => ({ drainDocumentWindows: () => Promise.resolve(true) }));
vi.mock("./resume", () => ({ captureOpenSpots: () => {}, flushSpots: () => Promise.resolve() }));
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

import { RICH_PROFILE } from "../editors/core/component-surfaces";
import type { EditorSurface } from "../editors/core/registry";
import { createFakeDocWorker, type FakeDocWorker } from "../editors/documenti/engine/fake-worker";
import type { DocWorkerEnvelope } from "../editors/documenti/engine/protocol";
import { DocEngine } from "../editors/documenti/engine/shared";
import { createDocFontRegistry, type FontFaceLike } from "../editors/documenti/fonts/faces";
import { mount as mountInput } from "../editors/documenti/input";
import { createFakeCanvas, fakePath } from "../editors/documenti/paint/fake-canvas";
import { mountDocumentiSurface } from "../editors/documenti/surface";
import { createFakeDocumentPackageState, fakeDocumentPackageApi } from "../host/fake-document-package";
import { t } from "../i18n/strings";
import { mountCloseGuard } from "./close-guard";
import { HELD_WAIT_MS, LEAVE_WAIT_MS, type Closing } from "./document-session-held";
import { DocumentSessionCollection } from "./document-session";
import { PackageSessions } from "./document-session-package";
import { fakeApi } from "./document-session-test-support";

const DOC = "Lettera.docx";
const dec = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/// Il tempo passa in fretta, ma i giri del motore finto restano veri.
const clock = (): void => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true });
};

const notices: string[] = [];
let surfaces: EditorSurface[] = [];
let unmount: () => void = () => {};

/// Un worker finto che si può far tacere: ciò che gli si chiede aspetta `speak`.
interface Quiet extends FakeDocWorker {
  hush(which?: (envelope: DocWorkerEnvelope) => boolean): void;
  speak(): void;
}

function quietWorker(delayMs: number): Quiet {
  const real = createFakeDocWorker({ delayMs });
  let mute: ((envelope: DocWorkerEnvelope) => boolean) | null = null;
  let held: DocWorkerEnvelope[] = [];
  return {
    ...real,
    post(envelope, transfer) {
      if (held.length > 0 || mute?.(envelope)) held.push(envelope);
      else real.post(envelope, transfer);
    },
    hush(which = () => true) {
      mute = which;
    },
    speak() {
      mute = null;
      const waiting = held;
      held = [];
      for (const envelope of waiting) real.post(envelope);
    },
  };
}

async function letter({ delayMs = 0, text = "ciao" } = {}) {
  const state = createFakeDocumentPackageState();
  state.files.set(DOC, { format: "docx", bytes: new TextEncoder().encode(text), revision: 1, readonly: null, missing: [], lang: null, body_only: false });
  const fake = fakeDocumentPackageApi(state);
  const port = {
    readPackage: vi.fn(fake.readPackage),
    writePackage: vi.fn(fake.writePackage),
    saveDraft: vi.fn(fake.saveDraft),
    readDraftPackage: vi.fn(fake.readDraftPackage),
    discardDraft: vi.fn(async (id: string) => void state.drafts.delete(id)),
    documentClosed: vi.fn(async () => {}),
  };
  const workers: Quiet[] = [];
  const createFace = (name: string): FontFaceLike => {
    const face: FontFaceLike = { family: name, load: async () => face };
    return face;
  };
  const packages = new PackageSessions<DocEngine>({
    port,
    vault: () => null,
    openKey: () => "chiave",
    engine: ({ crashed }) => new DocEngine({
      port: () => {
        const worker = quietWorker(delayMs);
        workers.push(worker);
        return worker;
      },
      crashed,
      fonts: { twins: async () => [], registry: createDocFontRegistry({ createFace, fontSet: null, digest: async (b) => [...b].join(".") }) },
      system: async () => [],
    }),
  });
  const sessions = new DocumentSessionCollection(fakeApi());
  sessions.attachPackages(packages);
  world.sessions = sessions;
  world.freeze = (frozen) => { for (const surface of surfaces) surface.setReadOnly!(frozen); };
  const pane = async (paneId = "pane:1") => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const surface = mountDocumentiSurface(RICH_PROFILE, { paneId, documentId: DOC, parent }, {
      sessions: packages,
      paintContext: () => createFakeCanvas().ctx,
      paintPath: fakePath,
      observeSize: () => () => {},
      parts: [{ name: "input", mount: mountInput }],
    });
    surfaces.push(surface);
    const root = parent.querySelector<HTMLElement>(".dx")!;
    const ime = root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
    await vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false));
    await wait(30);
    ime.focus();
    return {
      surface,
      type: (...letters: string[]): void => {
        for (const data of letters) ime.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data, bubbles: true, cancelable: true }));
      },
    };
  };
  const first = await pane();
  return {
    ...first,
    pane,
    port,
    sessions,
    packages,
    workers,
    worker: (): Quiet => workers[workers.length - 1]!,
    file: (): string => dec(state.files.get(DOC)!.bytes),
    draft: (): string | null => (state.drafts.has(DOC) ? dec(state.drafts.get(DOC)!.bytes) : null),
  };
}

/// La chiusura chiesta: `now` è `null` finché aspetta.
function closing() {
  const end: { now: boolean | null } = { now: null };
  void world.close!().then((closed) => { end.now = closed; });
  return end;
}

/// La ricarica: `true` se la webview chiede prima di uscire.
function reloadAsks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

const closeFailed = (reason: string): string => t("document.close_failed", { reason: t("document.held", { doc: DOC, reason }) });
const noAnswer = (): string => closeFailed(t("document.held_leave", { reason: t("document.held_no_answer") }));

beforeEach(() => {
  notices.length = 0;
  surfaces = [];
  unmount = mountCloseGuard({ notify: (message) => notices.push(message) });
});

afterEach(() => {
  vi.useRealTimers();
  unmount();
  for (const surface of surfaces) surface.destroy();
  document.body.replaceChildren();
});

describe("chiudere mentre il motore di un documento ha dei comandi in fila", () => {
  it("lento: si aspettano tutti, anche l'ultimo tasto, e il file li ha", async () => {
    const r = await letter({ delayMs: 20 });
    r.type("a", "b", "c", "d", "e");
    const end = closing();
    await vi.waitFor(() => expect(end.now).not.toBeNull());
    expect(end.now).toBe(true);
    expect(r.file()).toBe("abcdeciao");
    expect(notices).toEqual([]);
  });

  it("un tasto solo, senza risposta: il documento non si dice salvato, e la ricarica chiede", async () => {
    const r = await letter();
    r.worker().hush();
    r.type("a");
    expect(r.sessions.saveState(DOC)).toBe("non_salvato");
    expect(r.sessions.isDirty(DOC)).toBe(true);
    expect(reloadAsks()).toBe(true);
    r.worker().speak();
    await vi.waitFor(() => expect(r.file()).toBe("aciao"));
    await vi.waitFor(() => expect(r.sessions.saveState(DOC)).toBe("salvato"));
    expect(reloadAsks()).toBe(false);
  });

  it("un comando in viaggio che legge soltanto non sporca il documento e non ferma nessuno", async () => {
    const r = await letter();
    r.worker().hush();
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    expect(r.sessions.saveState(DOC)).toBe("salvato");
    expect(reloadAsks()).toBe(false);
    const end = closing();
    await vi.waitFor(() => expect(end.now).toBe(true));
  });

  it("muto: la prima chiusura lo dice, la seconda esce", async () => {
    const r = await letter();
    clock();
    r.worker().hush();
    r.type("a");
    const end = closing();
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS - 500);
    expect(end.now).toBeNull();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(end.now).toBe(false);
    expect(notices).toEqual([noAnswer()]);
    const again = closing();
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 500);
    expect(again.now).toBe(true);
    expect(notices).toHaveLength(1);
  });

  it("muto quando deve dare il file: vale la stessa regola", async () => {
    const r = await letter();
    clock();
    r.worker().hush(({ request }) => request.type === "serialize");
    r.type("a");
    await vi.advanceTimersByTimeAsync(50);
    const end = closing();
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS + 500);
    expect(end.now).toBe(false);
    expect(notices).toEqual([noAnswer()]);
    const again = closing();
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 500);
    expect(again.now).toBe(true);
    // Il file è quello di prima, intero.
    expect(r.file()).toBe("ciao");
  });

  it("muto e poi di nuovo pronto: la seconda chiusura salva tutto", async () => {
    const r = await letter();
    clock();
    r.worker().hush();
    r.type("a", "b");
    const end = closing();
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS + 500);
    expect(end.now).toBe(false);
    r.worker().speak();
    const again = closing();
    await vi.advanceTimersByTimeAsync(500);
    expect(again.now).toBe(true);
    expect(r.file()).toBe("abciao");
  });

  it("muto, e fra le due chiusure si scrive ancora: ciò che è nuovo ha la sua attesa", async () => {
    const r = await letter();
    clock();
    r.worker().hush();
    r.type("a");
    const end = closing();
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS + 500);
    expect(end.now).toBe(false);
    r.type("b");
    const again = closing();
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 500);
    expect(again.now).toBeNull();
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS);
    expect(again.now).toBe(false);
    expect(notices).toHaveLength(2);
  });

  it("cade mentre si chiude: la prima chiusura dice che manca qualcosa, la seconda esce con la bozza salvata", async () => {
    const r = await letter();
    r.worker().hush();
    r.type("a");
    const end = closing();
    r.worker().simulateCrash();
    await vi.waitFor(() => expect(end.now).toBe(false));
    expect(notices).toEqual([closeFailed(t("document.engine_lost"))]);
    const again = closing();
    await vi.waitFor(() => expect(again.now).toBe(true));
    expect(notices).toHaveLength(1);
  });

  it("cade dopo aver risposto a tutto: la battitura torna, e la chiusura la salva senza dire niente", async () => {
    const r = await letter();
    r.type("a", "b");
    await wait(60);
    r.worker().simulateCrash();
    const end = closing();
    await vi.waitFor(() => expect(end.now).toBe(true));
    expect(r.file()).toBe("abciao");
    expect(notices).toEqual([]);
  });

  it("cade e non si riapre: Fub si chiude, e la bozza che c'era resta", async () => {
    const r = await letter();
    r.type("a");
    await vi.waitFor(() => expect(r.sessions.isDirty(DOC)).toBe(true));
    await wait(20);
    await r.packages.flushBeforeClose();
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    r.type("b");
    await vi.waitFor(() => expect(r.draft()).toBe("abciao"));
    r.port.readPackage.mockRejectedValue(new Error("il file non si legge"));
    r.worker().simulateCrash();
    await vi.waitFor(() => expect(r.sessions.saveState(DOC)).toBe("fallito"));
    await wait(20);
    const end = closing();
    await vi.waitFor(() => expect(end.now).toBe(true));
    expect(r.draft()).toBe("abciao");
  });

  it("chiuso il riquadro, i comandi rimasti si contano ancora: la chiusura di Fub li aspetta", async () => {
    const r = await letter({ delayMs: 20 });
    r.type("a", "b", "c");
    r.surface.destroy();
    expect(r.sessions.saveState(DOC)).toBe("non_salvato");
    expect(reloadAsks()).toBe(true);
    const end = closing();
    await vi.waitFor(() => expect(end.now).not.toBeNull());
    expect(end.now).toBe(true);
    expect(r.file()).toBe("abcciao");
  });

  it("disco fermo e motore sano: si aspetta il disco, senza dire che il testo non è entrato, e la seconda chiusura non esce prima", async () => {
    const r = await letter();
    clock();
    let free = (): void => {};
    const stuck = new Promise<void>((done) => (free = done));
    const write = r.port.writePackage.getMockImplementation()!;
    r.port.writePackage.mockImplementation(async (...args) => {
      await stuck;
      return write(...args);
    });
    r.type("a");
    await vi.advanceTimersByTimeAsync(600);
    expect(r.port.writePackage).toHaveBeenCalledTimes(1);
    r.type("b");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(r.draft()).toBe("abciao");
    const end = closing();
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS + 5_000);
    const again = closing();
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 5_000);
    expect(notices).toEqual([]);
    expect([end.now, again.now]).toEqual([null, null]);
    free();
    await vi.advanceTimersByTimeAsync(500);
    expect([end.now, again.now]).toEqual([true, true]);
    expect(r.file()).toBe("abciao");
  });

  it("disco pieno: una chiusura prova a salvare una volta sola, poi la bozza basta", async () => {
    const r = await letter();
    r.port.writePackage.mockRejectedValue(new Error("disco pieno"));
    r.type("a");
    const end = closing();
    await vi.waitFor(() => expect(end.now).toBe(true));
    expect(r.port.writePackage).toHaveBeenCalledTimes(1);
    expect(r.draft()).toBe("aciao");
  });

  it("cambiare vault aspetta gli stessi comandi: niente resta sporco", async () => {
    const r = await letter({ delayMs: 20 });
    r.type("a", "b", "c");
    expect(await r.sessions.flushPendingSave()).toEqual([]);
    expect(r.file()).toBe("abcciao");
  });

  it("dopo un salvataggio a metà della battitura, un guasto non scambia per buona la bozza della revisione di prima", async () => {
    const r = await letter();
    clock();
    let free = (): void => {};
    const stuck = new Promise<void>((done) => (free = done));
    const write = r.port.writePackage.getMockImplementation()!;
    let refuse = (): void => {};
    const full = new Promise<never>((_, reject) => (refuse = () => reject(new Error("disco pieno"))));
    r.port.writePackage.mockImplementation(() => full);
    r.port.writePackage.mockImplementationOnce(async (...args) => {
      await stuck;
      return write(...args);
    });
    r.type("a");
    await vi.advanceTimersByTimeAsync(600);
    r.type("b");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(r.draft()).toBe("abciao");
    free();
    await vi.waitFor(() => expect(r.file()).toBe("aciao"));
    await vi.waitFor(() => expect(r.port.writePackage).toHaveBeenCalledTimes(2));
    r.port.saveDraft.mockClear();
    // Il motore cade mentre il secondo salvataggio è in viaggio, e il disco lo rifiuta.
    r.worker().simulateCrash();
    refuse();
    await vi.advanceTimersByTimeAsync(300);
    // La bozza di prima un'apertura la metterebbe da parte: ce n'è una nuova, sulla base di adesso.
    expect(r.port.saveDraft).toHaveBeenCalled();
    expect(r.port.saveDraft.mock.calls[0]![1]).toBe("2");
    expect(reloadAsks()).toBe(false);
    expect(r.draft()).toBe("abciao");
  });

  it("un foglio e un Word che tacciono insieme: un avviso solo con tutti e due, e la seconda chiusura esce", async () => {
    const r = await letter();
    await r.sessions.read("conti.xlsx");
    r.sessions.attachSurface("conti.xlsx", {
      id: "pane:2",
      sync: () => {},
      inFlight: { any: () => true, landed: () => new Promise<void>(() => {}), mark: () => "1" },
    });
    clock();
    r.worker().hush();
    r.type("a");
    const end = closing();
    await vi.advanceTimersByTimeAsync(HELD_WAIT_MS + 500);
    expect(end.now).toBe(false);
    const reason = t("document.held_leave", { reason: t("document.held_no_answer") });
    const held = ["conti.xlsx", DOC].map((doc) => t("document.held", { doc, reason })).join("; ");
    expect(notices).toEqual([t("document.close_failed", { reason: held })]);
    const again = closing();
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 500);
    expect(again.now).toBe(true);
    expect(notices).toHaveLength(1);
  });
});

describe("il file di un documento sparisce da fuori", () => {
  it("il motore tace su un tasto: l'esito dice che manca, e non che è in bozza", async () => {
    const r = await letter();
    clock();
    r.worker().hush();
    r.type("a");
    const outcome = Promise.resolve(r.sessions.handleExternalRemoval(DOC));
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 100);
    expect(await outcome).toEqual({ kind: "removed", dirty: true, lost: true, package: true });
    expect(r.draft()).toBeNull();
  });

  it("il motore risponde in tempo: il tasto è nella bozza", async () => {
    const r = await letter({ delayMs: 20 });
    r.type("a");
    expect(await r.sessions.handleExternalRemoval(DOC)).toEqual({ kind: "removed", dirty: true, package: true });
    expect(r.draft()).toBe("aciao");
  });
});
