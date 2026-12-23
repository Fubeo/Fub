// @vitest-environment happy-dom

// Chiudere Fub mentre il foglio aspetta il motore, con dei tasti tenuti in coda
// (`editors/grid/engine-leap.ts`): la guardia, la sessione e la griglia sono
// vere, finta è solo la risposta dell'host, che si tiene ferma.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  close: null as null | (() => Promise<boolean>),
  freeze: [] as boolean[],
  onFreeze: (_frozen: boolean): void => {},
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
  freezeDocumentSurfaces: (frozen: boolean) => {
    world.freeze.push(frozen);
    world.onFreeze(frozen);
  },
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

import fixture from "../__fixtures__/xlsx-grid.json";
import { COMPONENT_EDITORS, type SurfaceBootstrapOptions } from "../editors/core/bootstrap";
import { GRID_PROFILE, UI_GRID } from "../editors/core/component-surfaces";
import type { EditorSurface, LazySurfaceFactory } from "../editors/core/registry";
import { HELD_WAIT } from "../editors/grid/engine-leap";
import { findTextEditorOrThrow } from "../editors/text/test-support";
import { settle, typeInActiveCell, workbookHost } from "../editors/grid/test-support";
import { t } from "../i18n/strings";
import { mountCloseGuard } from "./close-guard";
import { commitLeaving, type Closing, LEAVE_WAIT_MS } from "./document-session-held";
import { DocumentSessionCollection } from "./document-session";
import type { SurfaceEdit } from "./document-session-contract";
import { fakeApi } from "./document-session-test-support";
import { RECORD_WAIT_MS } from "./hold-surfaces";

const DOC = "conti.xlsx";
const PANE = "pane:1";
const notices: string[] = [];
let api: ReturnType<typeof fakeApi>;
let sessions: DocumentSessionCollection;
let surfaces: EditorSurface[];
let unmount: () => void;

const turns = async (count = 14): Promise<void> => {
  for (let turn = 0; turn < count; turn += 1) await settle();
};
/// Il tempo passa in fretta, ma i giri della griglia restano veri.
const clock = (): void => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true });
};
const written = (): string[] => vi.mocked(api.writeDocument).mock.calls.map((call) => call[1]);
/// La frase di chi ha aspettato invano: la prossima chiusura passa.
const leaveFailed = (reason: string): string => closeFailed(t("document.held_leave", { reason }));
const closeFailed = (reason: string): string =>
  t("document.close_failed", { reason: t("document.held", { doc: DOC, reason }) });

/// La ragione dell'host che dice bloccata una cella, dentro una frase.
const LOCKED = t("grid.workbook.locked", { reason: t("grid.workbook.lock.other") }).replace(/\.$/u, "");

/// Il foglio aperto in una sessione, col cursore in A1; Ctrl+Fine porta in A5.
/// `pane` e `grid` per un secondo riquadro sullo stesso foglio.
async function sheet(pane = PANE, grid = workbookHost({ landing: () => ({ selection: "A5", active: "A5" }) })) {
  vi.mocked(api.writeDocument).mockImplementation(async (_id, text) => grid.save(text));
  const registration = COMPONENT_EDITORS[UI_GRID]![0]!.registration({
    gridHost: grid.host,
    onChange: (_pane: string, change: SurfaceEdit) => sessions.acceptSurfaceChange(DOC, pane, change),
    onSelectionChange: () => {},
    documentBase: () => {
      const now = sessions.inspect(DOC)?.base;
      return now?.kind === "descends_from" ? now.value : null;
    },
    documentWriting: () => sessions.writing(DOC),
  } as unknown as SurfaceBootstrapOptions);
  const factory = await (registration.factory as LazySurfaceFactory).load();
  const host = document.createElement("div");
  document.body.append(host);
  const surface = factory.mount(GRID_PROFILE, {
    paneId: pane, documentId: DOC, parent: host, formatId: "xlsx", revision: fixture.document_revision, compact: false,
  });
  const viewport = host.querySelector<HTMLElement>(".grid-viewport")!;
  Object.defineProperties(viewport, {
    clientWidth: { configurable: true, value: 900 },
    clientHeight: { configurable: true, value: 400 },
  });
  surfaces.push(surface);
  const buffer = surface.buffer!;
  buffer.setDoc(sessions.text(DOC)!);
  const attach = (): (() => void) => sessions.attachSurface(DOC, {
    id: pane,
    sync: (update) => buffer.syncDoc(update.kind === "operation" ? { text: update.text, operation: update.operation } : update.text),
    pendingText: () => buffer.pendingText!(),
    commitPending: () => buffer.commitPending!(),
    watchPending: (listener) => buffer.watchPending!(listener),
    inFlight: buffer.inFlight,
  });
  let detach = attach();
  /// Un'altra scheda, e poi di nuovo questa: la superficie si stacca come in
  /// `parkSurface`, e torna com'era.
  const park = async (): Promise<() => void> => {
    void commitLeaving(buffer);
    detach();
    await turns();
    return () => { detach = attach(); };
  };
  world.onFreeze = (frozen) => { for (const each of surfaces) each.setReadOnly!(frozen); };
  await turns();
  const press = (...keys: string[]): void => {
    for (const key of keys) viewport.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  };
  /// `text` nella cella scelta e Invio, che resta scelta.
  const enter = (text: string): void => typeInActiveCell(host, viewport, text);
  /// Grassetto sulla cella scelta: il giornale diventa di comandi.
  const bold = (): void => {
    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "b", code: "KeyB", ctrlKey: true, bubbles: true, cancelable: true }));
  };
  const leap = (): void => {
    grid.hold(true);
    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "End", ctrlKey: true, bubbles: true, cancelable: true }));
  };
  const answer = async (): Promise<void> => {
    grid.hold(false);
    grid.release();
    await turns();
  };
  return { grid, press, enter, bold, leap, answer, park };
}

/// La chiusura chiesta: `now` è `null` finché aspetta.
function closing() {
  const end: { now: boolean | null } = { now: null };
  void world.close!().then((closed) => { end.now = closed; });
  return end;
}

beforeEach(async () => {
  notices.length = 0;
  surfaces = [];
  world.freeze.length = 0;
  world.onFreeze = () => {};
  api = fakeApi();
  vi.mocked(api.readDocument).mockResolvedValue({
    text: "", revision: fixture.document_revision, format_id: "xlsx", source_kind: "bytes", text_kind: "grid_journal",
  } as Awaited<ReturnType<typeof api.readDocument>>);
  sessions = new DocumentSessionCollection(api);
  world.sessions = sessions;
  await sessions.read(DOC);
  unmount = mountCloseGuard({ notify: (message) => notices.push(message) });
});

afterEach(() => {
  vi.useRealTimers();
  unmount();
  for (const surface of surfaces) surface.destroy();
  document.body.replaceChildren();
});

describe("chiudere mentre il foglio aspetta il motore", () => {
  it("la risposta arriva: ciò che si era premuto è registrato, e si chiude", async () => {
    const { press, leap, answer } = await sheet();
    leap();
    press("1", "2", "Enter");
    const end = closing();
    await turns();
    expect(end.now).toBeNull();
    expect(world.freeze).toEqual([]);
    await answer();
    expect(end.now).toBe(true);
    expect(written().join()).toContain("12");
    expect(notices).toEqual([]);
  });

  it("la risposta arriva col testo nella cella aperta, senza Invio: si registra lo stesso", async () => {
    const { press, leap, answer } = await sheet();
    leap();
    press("1", "2");
    const end = closing();
    await answer();
    expect(end.now).toBe(true);
    expect(written().join()).toContain("12");
  });

  it("la risposta non arriva: si resta entro il limite, con una frase, e il testo si scrive quando arriva", async () => {
    const { press, leap, answer } = await sheet();
    clock();
    leap();
    press("1", "2", "Enter");
    const end = closing();
    await vi.advanceTimersByTimeAsync(HELD_WAIT - 500);
    expect(end.now).toBeNull();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(end.now).toBe(false);
    expect(notices).toEqual([leaveFailed(t("grid.leap.waiting"))]);
    // Una frase sola, dentro l'avviso.
    expect(t("grid.leap.waiting")).not.toMatch(/[.:]/u);
    expect(world.freeze).toEqual([]);
    expect(sessions.holdsText()).toBe(true);
    await answer();
    expect(sessions.text(DOC)).toContain("12");
    const again = closing();
    await turns();
    expect(again.now).toBe(true);
  });

  it("la coda va avanti piano: decide il limite di chi chiude, e la frase è una sola", async () => {
    const { grid, press, leap } = await sheet();
    clock();
    leap();
    press("=", "1", "+", "2", "Enter");
    const end = closing();
    // Il salto arriva quasi al limite della coda; la scrittura non risponde.
    await vi.advanceTimersByTimeAsync(HELD_WAIT - 1_000);
    grid.release();
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS - HELD_WAIT + 1_000);
    expect(end.now).toBe(false);
    expect(notices).toHaveLength(1);
    expect(world.freeze).toEqual([]);
  });

  it("un salto senza niente premuto dopo non ferma la chiusura", async () => {
    const { leap } = await sheet();
    leap();
    const end = closing();
    await turns();
    expect(end.now).toBe(true);
    expect(notices).toEqual([]);
  });

  it("solo frecce dopo il salto: non c'era testo, e la chiusura non parla di una modifica rifiutata", async () => {
    const { press, leap, answer } = await sheet();
    leap();
    press("ArrowDown", "ArrowRight");
    const end = closing();
    await answer();
    expect(notices).toEqual([]);
    expect(end.now).toBe(true);
  });

  it("la cella è già nella sessione e l'host risponde piano: non è più testo tenuto, e si chiude senza aspettarlo", async () => {
    const { grid, press, leap } = await sheet();
    leap();
    press("1", "2", "Enter");
    // Arriva il salto, e le letture dopo di lui; la scrittura resta ferma.
    for (let round = 0; round < 10 && grid.applied.length === 0; round += 1) {
      grid.release();
      await turns(4);
    }
    expect(sessions.text(DOC)).toContain("12");
    expect(sessions.holdsText()).toBe(false);
    expect(sessions.writesInFlight()).toBe(false);
    const end = closing();
    await turns();
    expect(notices).toEqual([]);
    expect(end.now).toBe(true);
    expect(written().pop()).toContain("12");
  });

  it("l'host rifiuta la cella: non si chiude in silenzio, e si dice perché", async () => {
    const { grid, press, leap, answer } = await sheet();
    leap();
    press("1", "2", "Enter");
    grid.failApply({ kind: "permission_denied", message: "bloccata" });
    const end = closing();
    await answer();
    expect(end.now).toBe(false);
    expect(sessions.text(DOC)).toBe("");
    expect(notices).toEqual([closeFailed(t("grid.close.refused", { reason: LOCKED }))]);
    // Detto una volta: la chiusura dopo non ha più niente da aspettare.
    const again = closing();
    await turns();
    expect(again.now).toBe(true);
  });

  it("anche senza un salto, una cella aperta che l'host rifiuta ferma la chiusura", async () => {
    const { grid, press } = await sheet();
    press("7");
    grid.failApply({ kind: "permission_denied", message: "bloccata" });
    const end = closing();
    await turns();
    expect(end.now).toBe(false);
    // Il testo non c'è più: l'avviso lo ridice, e non promette che resti.
    expect(notices).toEqual([closeFailed(t("grid.close.refused_text", { text: "7", reason: LOCKED }))]);
    const again = closing();
    await turns();
    expect(again.now).toBe(true);
    expect(notices).toHaveLength(1);
  });

  it("un rifiuto di prima non ferma la chiusura di una cella che entra", async () => {
    const { grid, press, enter } = await sheet();
    enter("7");
    grid.failApply({ kind: "permission_denied", message: "bloccata" });
    await turns();
    expect(sessions.text(DOC)).toBe("");
    grid.failApply(null);
    press("8");
    const end = closing();
    await turns();
    expect(end.now).toBe(true);
    expect(notices).toEqual([]);
    expect(written().join()).toContain("8");
  });
});

/// Che cosa si è appena confermato quando si chiude, e il foglio da cui si parte.
const JUST_WRITTEN = [
  { name: "una formula", text: "=1+2", commands: false },
  { name: "un valore in un foglio con comandi", text: "8", commands: true },
  { name: "una formula in un foglio con comandi", text: "=1+2", commands: true },
];

describe("chiudere subito dopo Invio, con l'host che non ha ancora risposto", () => {
  /// Il foglio con `text` confermato e la sua scrittura ferma nell'host.
  async function entered({ text, commands }: (typeof JUST_WRITTEN)[number]) {
    const kit = await sheet();
    if (commands) {
      kit.bold();
      await turns();
      expect(sessions.text(DOC)).toContain("home.bold");
    }
    kit.grid.hold(true);
    kit.enter(text);
    await turns();
    return kit;
  }

  for (const given of JUST_WRITTEN) {
    it(`${given.name}: si aspetta, e quando l'host risponde è salvato`, async () => {
      const { answer } = await entered(given);
      const end = closing();
      await turns();
      expect(end.now).toBeNull();
      expect(world.freeze).toEqual([]);
      await answer();
      expect(end.now).toBe(true);
      expect(notices).toEqual([]);
      expect(written().join()).toContain(given.text);
    });

    it(`${given.name}: l'host rifiuta, e non si chiude in silenzio`, async () => {
      const { grid, answer } = await entered(given);
      grid.failApply({ kind: "permission_denied", message: "bloccata" });
      const end = closing();
      await answer();
      expect(end.now).toBe(false);
      expect(notices).toEqual([closeFailed(t("grid.close.refused", { reason: LOCKED }))]);
      const again = closing();
      await turns();
      expect(again.now).toBe(true);
    });

    it(`${given.name}: l'host tace, e la seconda chiusura passa`, async () => {
      const { answer } = await entered(given);
      clock();
      const end = closing();
      await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
      expect(end.now).toBe(false);
      expect(notices).toEqual([leaveFailed(t("grid.leap.waiting"))]);
      expect(sessions.protectNow()).toEqual([DOC]);
      const again = closing();
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 100);
      expect(again.now).toBe(true);
      expect(notices).toHaveLength(1);
      await answer();
    });
  }

  it("una scrittura nuova fra le due chiusure ricomincia da capo", async () => {
    const { enter, press } = await entered(JUST_WRITTEN[1]!);
    clock();
    closing();
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
    press("ArrowDown");
    enter("9");
    const again = closing();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(again.now).toBeNull();
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
    expect(again.now).toBe(false);
    expect(notices).toHaveLength(2);
    const last = closing();
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 100);
    expect(last.now).toBe(true);
  });

  it("anche i tasti dietro un salto che non arriva: la seconda chiusura passa, un tasto nuovo no", async () => {
    const { press, leap } = await sheet();
    clock();
    leap();
    press("1", "2", "Enter");
    closing();
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
    expect(notices).toEqual([leaveFailed(t("grid.leap.waiting"))]);
    press("3");
    const again = closing();
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
    expect(again.now).toBe(false);
    const last = closing();
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 100);
    expect(last.now).toBe(true);
  });

  it("due formule in coda, e l'host riprende fra le due chiusure: si salvano tutte e due", async () => {
    const { enter, press, answer } = await entered(JUST_WRITTEN[0]!);
    clock();
    press("ArrowDown");
    enter("=3+4");
    closing();
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
    expect(notices).toEqual([leaveFailed(t("grid.leap.waiting"))]);
    const again = closing();
    await answer();
    expect(again.now).toBe(true);
    expect(written().pop()).toContain("=1+2");
    expect(written().pop()).toContain("=3+4");
  });

  it("scritto durante la prima attesa: la seconda chiusura non lo lascia", async () => {
    const { enter, press } = await entered(JUST_WRITTEN[1]!);
    clock();
    const end = closing();
    await vi.advanceTimersByTimeAsync(1_000);
    press("ArrowDown");
    enter("9");
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
    expect(end.now).toBe(false);
    // L'avviso non promette un'uscita che non c'è ancora.
    expect(notices).toEqual([closeFailed(t("grid.leap.waiting"))]);
    const again = closing();
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 100);
    expect(again.now).toBeNull();
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
    expect(again.now).toBe(false);
    expect(notices[1]).toBe(leaveFailed(t("grid.leap.waiting")));
  });

  it("una cella aperta senza Invio, con l'host che tace: la prima frase dice già che la seconda volta si esce", async () => {
    const { grid, bold, press } = await sheet();
    bold();
    await turns();
    grid.hold(true);
    press("8");
    clock();
    const end = closing();
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
    expect(end.now).toBe(false);
    expect(notices).toHaveLength(1);
    expect([t("grid.leap.waiting"), t("document.held_no_answer")].map(leaveFailed)).toContain(notices[0]);
    const again = closing();
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 100);
    expect(again.now).toBe(true);
  });

  it("la stessa cella in un foglio di soli valori è già nel giornale: scaduta l'attesa si salva e si esce", async () => {
    const { grid, press } = await sheet();
    grid.hold(true);
    press("8");
    clock();
    const end = closing();
    await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
    expect(notices).toEqual([]);
    expect(end.now).toBe(true);
    expect(written().pop()).toContain("8");
  });

  it("un valore in un foglio senza comandi è già nel giornale: chiusura e salvataggio non aspettano l'host", async () => {
    const { grid, enter } = await sheet();
    grid.hold(true);
    enter("8");
    expect(sessions.holdsText()).toBe(false);
    await sessions.flush(DOC);
    expect(written()).toHaveLength(1);
    expect(written()[0]).toContain("8");
    const end = closing();
    await turns();
    expect(end.now).toBe(true);
    expect(notices).toEqual([]);
  });

  it("una scrittura in viaggio non è testo tenuto, ma la ricarica chiede", async () => {
    const { answer } = await entered(JUST_WRITTEN[1]!);
    expect(sessions.holdsText()).toBe(false);
    sessions.protectNow();
    await turns();
    expect(sessions.protectNow()).toEqual([DOC]);
    await answer();
    sessions.protectNow();
    await turns();
    expect(sessions.protectNow()).toEqual([]);
    expect(vi.mocked(api.saveDraft).mock.calls.slice(-1)[0]![1]).toContain("8");
  });

  it("i tasti dietro un salto non sono nella bozza: la ricarica chiede", async () => {
    const { enter, press, leap } = await sheet();
    enter("5");
    await turns();
    leap();
    press("1", "2");
    sessions.protectNow();
    await turns();
    expect(sessions.protectNow()).toEqual([DOC]);
  });

  it("un comando che cade non tiene la bozza incompleta: se il file non si scrive, si chiude con lei", async () => {
    clock();
    const { grid, bold, answer } = await entered({ ...JUST_WRITTEN[1]!, text: "5" });
    vi.mocked(api.writeDocument).mockRejectedValue({ kind: "io", message: "disco" });
    await answer();
    grid.hold(true);
    bold();
    await vi.advanceTimersByTimeAsync(5_000);
    grid.failCommand({ kind: "bad_args", message: "no" });
    await answer();
    const end = closing();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(notices).toEqual([]);
    expect(end.now).toBe(true);
    expect(vi.mocked(api.saveDraft).mock.calls.slice(-1)[0]![1]).toContain("5");
  });

  it("dopo un salvataggio pulito la bozza se ne va, anche con un comando in viaggio che poi cade", async () => {
    const { grid, enter, bold, answer } = await sheet();
    enter("5");
    await turns();
    sessions.protectNow();
    await turns();
    vi.mocked(api.discardDraft).mockClear();
    let land = (): void => {};
    vi.mocked(api.writeDocument).mockImplementationOnce((_id, text) => new Promise((resolve) => {
      land = () => resolve(grid.save(text));
    }));
    void sessions.flush(DOC);
    await turns();
    grid.hold(true);
    bold();
    await turns();
    grid.failCommand({ kind: "bad_args", message: "no" });
    land();
    await turns();
    await answer();
    expect(sessions.inspect(DOC)).toMatchObject({ text: "", dirty: false });
    expect(api.discardDraft).toHaveBeenCalled();
  });

  it("un grassetto in viaggio si aspetta; rifiutato, ferma la chiusura con la ragione", async () => {
    const { grid, bold, answer } = await sheet();
    grid.hold(true);
    bold();
    await turns();
    const end = closing();
    await turns();
    expect(end.now).toBeNull();
    grid.failCommand({ kind: "bad_args", message: "no" });
    await answer();
    expect(end.now).toBe(false);
    expect(notices).toHaveLength(1);
  });

  it("Canc in un foglio con comandi si aspetta", async () => {
    const { grid, press, enter, bold, answer } = await sheet();
    enter("8");
    bold();
    await turns();
    grid.hold(true);
    press("Delete");
    await turns();
    const end = closing();
    await turns();
    expect(end.now).toBeNull();
    await answer();
    expect(end.now).toBe(true);
    expect(grid.applied[grid.applied.length - 1]!.patches[0]!.after).toBe("");
    expect(written().pop()).toContain("null");
  });

  it("un comando rifiutato dopo l'8 non lo tiene fuori dalla sessione", async () => {
    const { grid, bold, answer } = await entered(JUST_WRITTEN[1]!);
    bold();
    grid.failCommand({ kind: "bad_args", message: "no" });
    await answer();
    expect(sessions.text(DOC)).toContain("8");
  });
});

describe("chiudere mentre un salvataggio fa riaprire il foglio", () => {
  /// Un salvataggio in volo: `land` lo fa arrivare al disco e alle superfici.
  async function saving() {
    const kit = await sheet();
    kit.bold();
    await turns();
    kit.enter("5");
    kit.press("ArrowDown");
    await turns();
    let land = (): void => {};
    vi.mocked(api.writeDocument).mockImplementationOnce((_id, text) => new Promise((resolve) => {
      land = () => resolve(kit.grid.save(text));
    }));
    void sessions.flush(DOC);
    await turns();
    return { ...kit, land: () => land() };
  }

  it("la cella battuta intanto si riscrive sul foglio nuovo, e la chiusura la aspetta", async () => {
    const { grid, press, land } = await saving();
    grid.hold(true);
    press("8");
    const end = closing();
    await turns();
    land();
    await turns();
    // La scrittura di prima risponde a una sessione chiusa; quella riportata parte.
    grid.release();
    await turns();
    expect(end.now).toBeNull();
    grid.hold(false);
    grid.release();
    await turns();
    expect(notices).toEqual([]);
    expect(end.now).toBe(true);
    expect(written().pop()).toContain("8");
  });

  it("se la riapertura fallisce, la chiusura non dice «riuscito»", async () => {
    const { grid, press, land } = await saving();
    grid.hold(true);
    press("8");
    const end = closing();
    await turns();
    vi.spyOn(grid.host, "openGridBytes").mockRejectedValue({ kind: "io", message: "disco" });
    land();
    await turns();
    grid.hold(false);
    grid.release();
    await turns();
    expect(end.now).toBe(false);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("disco");
    const again = closing();
    await turns();
    expect(again.now).toBe(true);
  });

  it("se la riapertura è fallita prima, la chiusura dopo lo dice una volta", async () => {
    const { grid, enter, land } = await saving();
    grid.hold(true);
    enter("8");
    await turns();
    vi.spyOn(grid.host, "openGridBytes").mockRejectedValue({ kind: "io", message: "disco" });
    land();
    grid.hold(false);
    grid.release();
    await turns();
    expect(sessions.protectNow()).toEqual([DOC]);
    const end = closing();
    await turns();
    expect(end.now).toBe(false);
    expect(notices[0]).toContain("disco");
    const again = closing();
    await turns();
    expect(again.now).toBe(true);
  });

  it("una riapertura fallita non conta per rifiutato un valore già nel giornale", async () => {
    const { grid, press, enter } = await sheet();
    enter("5");
    await turns();
    let land = (): void => {};
    vi.mocked(api.writeDocument).mockImplementationOnce((_id, text) => new Promise((resolve) => {
      land = () => resolve(grid.save(text));
    }));
    void sessions.flush(DOC);
    await turns();
    vi.spyOn(grid.host, "openGridBytes").mockRejectedValue({ kind: "io", message: "disco" });
    grid.hold(true);
    press("ArrowDown");
    enter("8");
    land();
    const end = closing();
    await turns();
    grid.hold(false);
    grid.release();
    await turns();
    expect(notices).toEqual([]);
    expect(end.now).toBe(true);
    expect(written().pop()).toContain("8");
  });

  it("un comando che la riapertura lascia fuori lo dice, e l'avviso resta", async () => {
    const { grid, bold, land } = await saving();
    grid.hold(true);
    bold();
    await turns();
    land();
    await turns();
    grid.hold(false);
    grid.release();
    await turns();
    expect(document.querySelector(".grid-notice")!.textContent).toContain(t("grid.workbook.reopened"));
  });
});

describe("due riquadri sullo stesso foglio", () => {
  it("ciò che ognuno ha in viaggio o nella cella aperta è salvato, e niente aspetta sé stesso", async () => {
    const one = await sheet();
    one.bold();
    await turns();
    const two = await sheet("pane:2", one.grid);
    two.press("ArrowDown");
    two.press("9");
    one.grid.hold(true);
    one.enter("8");
    await turns();
    const end = closing();
    await turns();
    expect(end.now).toBeNull();
    // Senza far passare i limiti di attesa: qui l'orologio è vero.
    await one.answer();
    await turns(40);
    expect(notices).toEqual([]);
    expect(end.now).toBe(true);
    const [last] = written().slice(-1);
    expect(last).toContain("8");
    expect(last).toContain("9");
  });
});

describe("due riquadri, uno con una scrittura in viaggio", () => {
  it("la bozza periodica non chiude la cella che si scrive nell'altro", async () => {
    clock();
    const one = await sheet();
    one.bold();
    await turns();
    const two = await sheet("pane:2", one.grid);
    one.grid.hold(true);
    one.enter("8");
    await turns();
    two.press("ArrowDown");
    two.press("1");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(document.querySelectorAll<HTMLElement>(".grid-cell-editor:not([hidden])")).toHaveLength(1);
    expect(sessions.holdsText()).toBe(true);
    await one.answer();
  });
});

describe("ciò che è già arrivato non torna", () => {
  it("un 8 annullato prima che l'host rispondesse non ricompare dopo il salvataggio", async () => {
    const { grid, press, enter, bold, answer } = await sheet();
    bold();
    await turns();
    grid.hold(true);
    enter("8");
    press("ArrowDown");
    const viewport = document.querySelector<HTMLElement>(".grid-viewport")!;
    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    await answer();
    expect(sessions.text(DOC)).not.toContain("8");
    await sessions.flush(DOC);
    await turns();
    expect(sessions.text(DOC)).toBe("");
    expect(written().join()).not.toContain("8");
  });
});

describe("un avviso del foglio che non è un rifiuto", () => {
  /// Le riletture falliscono finché non si chiama ciò che rende.
  const failReread = (grid: ReturnType<typeof workbookHost>): (() => void) => {
    const spy = vi.spyOn(grid.host, "gridBytesWindow").mockRejectedValue(new Error("lettura"));
    return () => spy.mockRestore();
  };

  it("la scrittura è accettata e la rilettura no: si chiude, senza dire che manca", async () => {
    const { grid, press } = await sheet();
    press("7");
    failReread(grid);
    const end = closing();
    await turns();
    expect(notices).toEqual([]);
    expect(end.now).toBe(true);
    expect(written().join()).toContain("7");
  });

  it("un avviso di prima, poi un salto con sole frecce: si chiude", async () => {
    const { grid, press, enter, leap, answer } = await sheet();
    const reread = failReread(grid);
    enter("7");
    await turns();
    reread();
    leap();
    press("ArrowDown", "ArrowRight");
    const end = closing();
    await answer();
    expect(notices).toEqual([]);
    expect(end.now).toBe(true);
  });
});

describe("salvare un foglio", () => {
  it("una cella aperta che entra si salva una volta", async () => {
    const { grid, press } = await sheet();
    press("7");
    await sessions.flush(DOC);
    await turns();
    expect(grid.applied).toHaveLength(1);
    expect(written()).toHaveLength(1);
    expect(written()[0]).toContain("7");
  });

  it("dopo un rifiuto non si riprova da sé, e il testo rifiutato non va nel file", async () => {
    const { grid, press } = await sheet();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    clock();
    press("7");
    grid.failApply({ kind: "permission_denied", message: "bloccata" });
    await sessions.flush(DOC);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(grid.applied).toHaveLength(1);
    expect(written().filter((text) => text.includes("7"))).toEqual([]);
    expect(written().length).toBeLessThanOrEqual(1);
    logged.mockRestore();
  });
});

describe("chiudere mentre una formula si controlla", () => {
  /// Il foglio con `=1+2` confermata e il motore che la prova quando lo dice
  /// la prova: `answerProbe` risponde a tutte le richieste ferme.
  async function checking(...after: string[]) {
    const probes: ((ok: boolean) => void)[] = [];
    const kit = await sheet(PANE, workbookHost({
      evaluate: () => new Promise<void>((resolve, reject) => {
        probes.push((ok) => ok ? resolve() : reject({ kind: "bad_args", message: "Formula parse error" }));
      }),
    }));
    const viewport = document.querySelector<HTMLElement>(".grid-viewport")!;
    const formula = (text: string, enter = true): void => {
      kit.press(text[0]!);
      findTextEditorOrThrow(document.querySelector<HTMLElement>(".grid-cell-editor")!).dispatch({
        changes: { from: 0, to: 1, insert: text },
      });
      if (enter) {
        document.querySelector(".grid-cell-editor .cm-content")!
          .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      }
    };
    formula("=1+2");
    kit.press(...after);
    await turns();
    expect(probes).toHaveLength(1);
    const answerProbe = async (ok: boolean): Promise<void> => {
      for (const probe of probes.splice(0)) probe(ok);
      await turns();
    };
    const draft = (): string | null => {
      const editor = document.querySelector<HTMLElement>(".grid-cell-editor:not([hidden])");
      return editor && findTextEditorOrThrow(editor).state.doc.toString();
    };
    return { ...kit, viewport, formula, answerProbe, draft };
  }
  const refusedOpen = (): string => closeFailed(t("document.held_exit", { reason: t("grid.leap.formula") }));

  it("è testo tenuto finché si controlla, poi una scrittura in viaggio: mai tutte e due, né nessuna", async () => {
    const { grid, answerProbe, answer } = await checking();
    const state = (): [boolean, boolean] => [sessions.holdsText(), sessions.writesInFlight()];
    expect(state()).toEqual([true, false]);
    // La ricarica in quel momento chiede.
    sessions.protectNow();
    await turns();
    expect(sessions.protectNow()).toEqual([DOC]);
    grid.hold(true);
    await answerProbe(true);
    expect(state()).toEqual([false, true]);
    expect(sessions.protectNow()).toEqual([DOC]);
    await answer();
    expect(state()).toEqual([false, false]);
    expect(sessions.text(DOC)).toContain("=1+2");
  });

  for (const [name, after] of [["da sola", []], ["con «5» in coda dietro", ["5", "Enter"]]] as const) {
    it(`${name}: la risposta è buona, e tutto è salvato`, async () => {
      const { answerProbe } = await checking(...after);
      const end = closing();
      await turns();
      expect(end.now).toBeNull();
      await answerProbe(true);
      expect(notices).toEqual([]);
      expect(end.now).toBe(true);
      expect(written().pop()).toContain("=1+2");
      if (after.length) expect(written().pop()).toContain("5");
    });

    it(`${name}: rifiutata, resta aperta col suo testo, e la frase lo dice con l'uscita`, async () => {
      const { answerProbe, draft } = await checking(...after);
      const end = closing();
      await answerProbe(false);
      expect(end.now).toBe(false);
      expect(notices).toEqual([refusedOpen()]);
      expect(draft()).toBe("=1+2");
      expect(world.freeze).toEqual([]);
      // Non è un silenzio: chiudere di nuovo non la butta.
      const again = closing();
      await turns();
      await answerProbe(false);
      expect(again.now).toBe(false);
      expect(draft()).toBe("=1+2");
    });

    it(`${name}: l'host tace, la prima chiusura dice che la seconda esce, e la seconda esce`, async () => {
      clock();
      const { grid } = await checking(...after);
      grid.hold(true);
      const end = closing();
      await vi.advanceTimersByTimeAsync(RECORD_WAIT_MS);
      expect(end.now).toBe(false);
      expect(notices).toHaveLength(1);
      expect([t("grid.leap.waiting"), t("document.held_no_answer")].map(leaveFailed)).toContain(notices[0]);
      const again = closing();
      await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 100);
      expect(again.now).toBe(true);
      expect(notices).toHaveLength(1);
    });
  }

  it("Ctrl+S la aspetta, e la scrive", async () => {
    const { answerProbe } = await checking();
    const saved = sessions.flush(DOC);
    await turns();
    expect(written()).toEqual([]);
    await answerProbe(true);
    await expect(saved).resolves.toBe(false);
    expect(written().pop()).toContain("=1+2");
  });
});

describe("una formula sbagliata lasciata aperta, senza Invio", () => {
  // La X della finestra sta nella pagina: premerla toglie il fuoco alla cella
  // prima che la chiusura cominci.
  for (const blurred of [false, true]) it(`resta aperta col suo testo, e l'avviso dice come lasciarla${blurred ? " (chiusa col puntatore)" : ""}`, async () => {
    const refuse = (): Promise<void> => Promise.reject({ kind: "bad_args", message: "Formula parse error" });
    const { grid, press } = await sheet(PANE, workbookHost({ evaluate: refuse }));
    press("=");
    const cell = (): HTMLElement | null => document.querySelector<HTMLElement>(".grid-cell-editor:not([hidden])");
    findTextEditorOrThrow(cell()!).dispatch({ changes: { from: 0, to: 1, insert: "=1+" } });
    if (blurred) {
      const content = cell()!.querySelector<HTMLElement>(".cm-content")!;
      content.focus();
      expect(document.activeElement).toBe(content);
      content.blur();
      await turns();
    }
    const end = closing();
    await turns();
    expect(end.now).toBe(false);
    expect(notices).toEqual([closeFailed(t("document.held_exit", { reason: t("grid.leap.formula") }))]);
    expect(notices[0]).toContain("Esc");
    expect(findTextEditorOrThrow(cell()!).state.doc.toString()).toBe("=1+");
    expect(grid.applied).toEqual([]);
    // Lasciata con Esc, si chiude.
    cell()!.querySelector(".cm-content")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    const again = closing();
    await turns();
    expect(again.now).toBe(true);
  });

  it("messa da parte e ripresa, la sessione sa che il suo testo è ancora aperto", async () => {
    const refuse = (): Promise<void> => Promise.reject({ kind: "bad_args", message: "Formula parse error" });
    const { press, park } = await sheet(PANE, workbookHost({ evaluate: refuse }));
    press("=");
    const cell = (): HTMLElement | null => document.querySelector<HTMLElement>(".grid-cell-editor:not([hidden])");
    findTextEditorOrThrow(cell()!).dispatch({ changes: { from: 0, to: 1, insert: "=1+" } });
    const back = await park();
    expect(sessions.holdsText()).toBe(false);
    back();
    await turns();
    expect(findTextEditorOrThrow(cell()!).state.doc.toString()).toBe("=1+");
    expect(sessions.holdsText()).toBe(true);
    // F5 chiede, e la chiusura lo dice.
    sessions.protectNow();
    await turns();
    expect(sessions.protectNow()).toEqual([DOC]);
    const end = closing();
    await turns();
    expect(end.now).toBe(false);
    expect(notices).toEqual([closeFailed(t("document.held_exit", { reason: t("grid.leap.formula") }))]);
  });

  it("una buona, senza Invio, si salva", async () => {
    const { press } = await sheet();
    press("=");
    findTextEditorOrThrow(document.querySelector<HTMLElement>(".grid-cell-editor:not([hidden])")!)
      .dispatch({ changes: { from: 0, to: 1, insert: "=1+2" } });
    const end = closing();
    await turns();
    expect(notices).toEqual([]);
    expect(end.now).toBe(true);
    expect(written().pop()).toContain("=1+2");
  });
});
